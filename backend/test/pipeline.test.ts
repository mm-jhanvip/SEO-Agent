import { afterEach, describe, expect, it, vi } from "vitest";
import { Document as DocxDocument, HeadingLevel, Packer, Paragraph } from "docx";
import { LlmCallBudget } from "../src/services/callBudget.js";
import { isAuthorizedCaseStudyUser } from "../src/services/caseStudyPage.js";
import { callStructured } from "../src/services/llm.js";
import { DocumentParseError, parseDocument, sliceForLlm } from "../src/services/parser.js";
import { filterSafeRewrites, overallModelScore } from "../src/services/pipeline.js";
import { checkSeo } from "../src/services/scorer.js";
import type { ModelScoreBreakdown } from "../src/types.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function createTextPdf(text: string): Buffer {
  const escaped = text.replace(/[\\()]/g, "\\$&");
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "binary");
}

describe("LLM call budget", () => {
  it("allows at most two model operations and does not run a third", async () => {
    const budget = new LlmCallBudget();
    const operation = vi.fn(async () => "ok");

    await budget.invoke(operation);
    await budget.invoke(operation);
    await expect(budget.invoke(operation)).rejects.toThrow("budget has been exhausted");

    expect(operation).toHaveBeenCalledTimes(2);
    expect(budget.calls).toBe(2);
  });
});

describe("bounded source slices", () => {
  it("caps headings and source word slices before any LLM call", async () => {
    const headings = Array.from({ length: 20 }, (_, index) => ({ level: "h2", text: `Heading ${index}` }));
    const input = {
      filename: "long.md",
      title: "",
      meta_description: "",
      url_slug: "",
      headings,
      links: [],
      text: Array.from({ length: 800 }, (_, index) => `word${index}`).join(" "),
      word_count: 800,
    };

    const slices = sliceForLlm(input, Array.from({ length: 80 }, (_, index) => `fact${index}`));

    expect(slices.headings).toHaveLength(15);
    expect(slices.intro.split(/\s+/)).toHaveLength(250);
    expect(slices.tail.split(/\s+/)).toHaveLength(200);
    expect(slices.locked_facts).toHaveLength(60);
    expect(slices.metric_excerpts.length).toBeLessThanOrEqual(5);
  });

  it("extracts Markdown metadata separately from case-study body text", async () => {
    const content = [
      "Title: A verified case study",
      "Meta Description: A clear description of the documented challenge and results for a B2B audience.",
      "URL Slug: verified-case-study",
      "",
      "# Challenge",
      "",
      "The company improved its process by 25%.",
    ].join("\n");

    const document = await parseDocument("case.md", Buffer.from(content));

    expect(document.title).toBe("A verified case study");
    expect(document.url_slug).toBe("verified-case-study");
    expect(document.text).not.toContain("URL Slug:");
    expect(document.headings).toContainEqual({ level: "h1", text: "Challenge" });
    expect(document.text).toContain("25%");

    const baseline = checkSeo(document, ["Acme", "Azure"]);
    expect(baseline.signals).toMatchObject({
      numeric_facts: ["25"],
      h1_count: 1,
      heading_count: 1,
      heading_hierarchy_valid: true,
      sentence_count: 2,
      paragraph_count: 2,
    });
    expect(baseline.checks.find(({ item }) => item.startsWith("Quantified outcomes"))?.status).toBe("warn");
  });
});

describe("document format extraction", () => {
  it("extracts text from a valid PDF with the maintained parser", async () => {
    const document = await parseDocument("sample.pdf", createTextPdf("Extracted PDF case study text."));

    expect(document.text).toContain("Extracted PDF case study text.");
    expect(document.word_count).toBeGreaterThan(0);
  });

  it("extracts headings and body text from DOCX", async () => {
    const buffer = await Packer.toBuffer(new DocxDocument({
      sections: [{
        children: [
          new Paragraph({ text: "DOCX case study", heading: HeadingLevel.HEADING_1 }),
          new Paragraph("A verified result reduced delivery time by 25 percent."),
        ],
      }],
    }));

    const document = await parseDocument("sample.docx", buffer);

    expect(document.text).toContain("A verified result reduced delivery time");
    expect(document.headings).toContainEqual({ level: "h1", text: "DOCX case study" });
  });

  it("extracts HTML metadata, headings, links, and body", async () => {
    const html = [
      "<html><head><title>HTML Case Study</title>",
      '<meta name="description" content="A verified case study with clear results.">',
      "</head><body><h1>Measured results</h1><p>Teams reduced delays by 25%.</p>",
      '<a href="/services">Related service</a></body></html>',
    ].join("");

    const document = await parseDocument("sample.html", Buffer.from(html));

    expect(document.title).toBe("HTML Case Study");
    expect(document.meta_description).toBe("A verified case study with clear results.");
    expect(document.headings).toContainEqual({ level: "h1", text: "Measured results" });
    expect(document.links).toContain("/services");
    expect(document.text).toContain("Teams reduced delays");
  });

  it("reports empty and unsupported files at the validation stage", async () => {
    await expect(parseDocument("empty.md", Buffer.alloc(0)))
      .rejects.toMatchObject({ stage: "file-validation" });
    await expect(parseDocument("notes.txt", Buffer.from("Some text")))
      .rejects.toMatchObject({ stage: "file-validation", statusCode: 415 });
  });
});

describe("rewrite fact locks", () => {
  it("withholds rewrites that change locked metrics but permits unchanged facts", () => {
    const result = filterSafeRewrites([
      { section: "Results", location: "Results", before: "Acme reduced costs by 15% using Azure.", text: "Acme reduced costs by 12% using Azure.", why: "" },
      { section: "Summary", location: "Summary", before: "Acme reduced costs by 15% using Azure.", text: "Using Azure, Acme reduced costs by 15%.", why: "" },
    ], ["Acme", "15%", "Azure"]);

    expect(result.safe).toHaveLength(1);
    expect(result.safe[0].text).toContain("15%");
    expect(result.warnings).toHaveLength(1);
  });
});

describe("model SEO scoring", () => {
  it("accepts model scores and evidence for each SEO category", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    const modelResult = {
      score_breakdown: {
        meta_tags: { score: 80, rationale: "Title is relevant; description needs work." },
        links: { score: 70, rationale: "Few source links were extracted." },
        readability: { score: 85, rationale: "Most sentences are concise." },
        content_quality: { score: 90, rationale: "Results are specific and supported." },
        content_structure: { score: 85, rationale: "Headings form a useful hierarchy." },
      },
    };
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: { content: JSON.stringify(modelResult) } }),
    })));

    const response = await callStructured<{ score_breakdown: typeof modelResult.score_breakdown }>(
      "enhancement", "score the document", {},
    );

    expect(response.result.score_breakdown.meta_tags.score).toBe(80);
    expect(response.result.score_breakdown.content_structure.rationale).toContain("hierarchy");
    expect(overallModelScore(response.result.score_breakdown)).toBe(82);
  });

  it("rejects incomplete model scorecards instead of accepting a static fallback", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: { content: JSON.stringify({ score: 94 }) } }),
    })));

    await expect(callStructured("enhancement", "score the document", {}))
      .rejects.toThrow("Structured response validation failed");
  });

  it("derives the overall score from categories instead of trusting a model total", async () => {
    vi.stubEnv("LLM_PROVIDER", "ollama");
    const categoryScore = { score: 80, rationale: "Evidence supports this assessment." };
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        message: {
          content: JSON.stringify({
            score: 94,
            score_breakdown: {
              meta_tags: categoryScore,
              links: categoryScore,
              readability: categoryScore,
              content_quality: categoryScore,
              content_structure: categoryScore,
            },
          }),
        },
      }),
    })));

    const response = await callStructured<{ score_breakdown: ModelScoreBreakdown }>(
      "enhancement", "score the document", {},
    );

    expect(overallModelScore(response.result.score_breakdown)).toBe(80);
  });
});

describe("restricted generator account", () => {
  it("requires a verified email that matches the server allowlist", () => {
    vi.stubEnv("CASE_STUDY_PAGE_EMAIL", "mm.jhanvip@gmail.com");

    expect(isAuthorizedCaseStudyUser("MM.JHANVIP@GMAIL.COM", true)).toBe(true);
    expect(isAuthorizedCaseStudyUser("mm.jhanvip@gmail.com", false)).toBe(false);
    expect(isAuthorizedCaseStudyUser("other@example.com", true)).toBe(false);

    vi.unstubAllEnvs();
  });
});

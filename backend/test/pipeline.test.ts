import { afterEach, describe, expect, it, vi } from "vitest";
import { Document as DocxDocument, HeadingLevel, Packer, Paragraph } from "docx";
import mammoth from "mammoth";
import { buildOptimizedCaseStudy, buildOptimizedDocx } from "../src/services/assembler.js";
import { LlmCallBudget } from "../src/services/callBudget.js";
import { buildCaseStudyPagePreview, isAuthorizedCaseStudyUser } from "../src/services/caseStudyPage.js";
import { callStructured, resetGeminiPoolState, resolveGeminiApiKeys, resolveGeminiModels } from "../src/services/llm.js";
import { DocumentParseError, candidateFacts, parseDocument, sliceForLlm } from "../src/services/parser.js";
import { filterSafeRewrites, overallModelScore } from "../src/services/pipeline.js";
import { checkSeo, computeRubricFacts } from "../src/services/scorer.js";
import type { Enhancement, ModelScoreBreakdown } from "../src/types.js";

afterEach(() => {
  resetGeminiPoolState();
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

  it("preserves PDF paragraph breaks and headings from vertical spacing and font size", async () => {
    const stream = [
      "BT",
      "/F1 20 Tf 62 760 Td (Scaling Concrete Dispatch Software) Tj",
      "/F1 10 Tf 0 -28 Td (First paragraph summarizes the platform and goals.) Tj",
      "0 -24 Td (Second paragraph explains the architecture improvements.) Tj",
      "0 -24 Td (Third paragraph highlights verified results.) Tj",
      "ET",
    ].join("\n");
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

    const document = await parseDocument("structured.pdf", Buffer.from(pdf, "binary"));
    const baseline = checkSeo(document);

    expect(document.headings).toContainEqual({ level: "h1", text: "Scaling Concrete Dispatch Software" });
    expect(baseline.signals.paragraph_count).toBe(4);
    expect(baseline.signals.long_paragraph_count).toBe(0);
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

describe("restricted generator account and static page preview", () => {
  it("requires a verified email that matches the server allowlist", () => {
    vi.stubEnv("CASE_STUDY_PAGE_EMAIL", "mm.jhanvip@gmail.com");

    expect(isAuthorizedCaseStudyUser("MM.JHANVIP@GMAIL.COM", true)).toBe(true);
    expect(isAuthorizedCaseStudyUser("mm.jhanvip@gmail.com", false)).toBe(false);
    expect(isAuthorizedCaseStudyUser("other@example.com", true)).toBe(false);

    vi.unstubAllEnvs();
  });

  it("builds verified structured static page preview data with fallback sections", async () => {
    const body = [
      "# Scaling Concrete Dispatch Software",
      "",
      "## Project Overview",
      "",
      "Truckast connects concrete suppliers and job sites using .NET and SQL Server.",
      "",
      "## Key Results",
      "",
      "- Reduced SQL Server CPU spikes during peak pours.",
      "- Lowered logical reads across core stored procedures.",
    ].join("\n");
    const doc = await parseDocument("truckast.md", Buffer.from(body));
    const enhancement: Enhancement = {
      score: 82,
      meta_title: "Scaling Concrete Dispatch Software | Truckast Case Study",
      meta_description: "How .NET engineering and SQL Server query optimization stabilized Truckast concrete dispatch operations.",
      slug: "scaling-concrete-dispatch-software",
      h1_suggestion: "Scaling Concrete Dispatch Software",
      seo_issues: [],
      rewritten_sections: [],
      faqs: [
        {
          question: "How was SQL Server tuned?",
          answer: "Stored procedures were analyzed and rewritten to lower logical reads and CPU spikes.",
        },
      ],
      cta: "Contact our engineering team to optimize your SQL Server platform.",
      case_study_page: {
        client: { text: "Truckast", source_evidence: "Truckast connects concrete suppliers" },
        industry: { text: "Construction Technology", source_evidence: "concrete suppliers and job sites" },
        role_team: { text: ".NET and SQL Server Developer", source_evidence: ".NET and SQL Server" },
        technologies: [{ text: "SQL Server", source_evidence: "SQL Server" }],
        project_overview: { text: "Truckast connects concrete suppliers and job sites using .NET and SQL Server.", source_evidence: "Truckast connects concrete suppliers" },
        challenge: { text: "CPU spikes slowed peak dispatch operations.", source_evidence: "Reduced SQL Server CPU spikes" },
        solution: { text: "Tuned core stored procedures to lower logical reads.", source_evidence: "Lowered logical reads across core stored procedures" },
        results: [{ text: "Reduced SQL Server CPU spikes during peak pours.", source_evidence: "Reduced SQL Server CPU spikes" }],
        features: [],
        approach: { text: "", source_evidence: "" },
        before_state: { text: "", source_evidence: "" },
        after_state: { text: "", source_evidence: "" },
        delivery_phases: [],
        listing_summary: { text: "", source_evidence: "" },
      },
    };

    const preview = buildCaseStudyPagePreview(doc, enhancement, body);

    expect(preview.title).toBe("Scaling Concrete Dispatch Software");
    expect(preview.slug).toBe("scaling-concrete-dispatch-software");
    expect(preview.client).toBe("Truckast");
    expect(preview.technologies).toContain("SQL Server");
    expect(preview.results).toHaveLength(1);
    expect(preview.faqs).toHaveLength(1);
    expect(preview.fallback_sections.length).toBeGreaterThanOrEqual(2);
    expect(preview.cta).toContain("SQL Server");
  });
});

describe("optimized case study score projection and DOCX export", () => {
  it("computes positive score improvement when applying SEO fixes to a weak draft", async () => {
    const rawDraft = [
      "Acme Dispatch Modernization",
      "",
      "Acme faced slow SQL queries and frequent dispatch delays across regional plants.",
      "",
      "• Rewrote heavy SQL Server stored procedures.",
      "• Tuned indexes and eliminated redundant database reads.",
      "",
      "The dispatch platform became much more responsive and stable during peak morning pours.",
    ].join("\n");

    const document = await parseDocument("draft.md", Buffer.from(rawDraft));
    const baseline = checkSeo(document);
    const enhancement: Enhancement = {
      score: 46,
      score_breakdown: {
        meta_tags: { score: 0, rationale: "Missing meta title and description." },
        links: { score: 0, rationale: "No internal or external links found." },
        readability: { score: 85, rationale: "Short clear sentences." },
        content_quality: { score: 65, rationale: "Clear problem and solution, missing verified metrics." },
        content_structure: { score: 30, rationale: "Missing H1 and section headings." },
      },
      meta_title: "Acme Dispatch SQL Optimization | Engineering Case Study",
      meta_description: "See how SQL Server query tuning and index optimization eliminated dispatch bottlenecks and stabilized Acme regional plant operations.",
      slug: "acme-dispatch-sql-optimization",
      h1_suggestion: "Scaling Acme Dispatch With SQL Server Optimization",
      seo_issues: [],
      rewritten_sections: [
        {
          section: "Overview",
          location: "Overview",
          before: "Acme faced slow SQL queries and frequent dispatch delays across regional plants.",
          text: "Acme faced slow SQL Server queries that caused dispatch delays across its regional concrete plants.",
          why: "Adds primary keyword context while preserving facts.",
        },
      ],
      faqs: [
        {
          question: "How did SQL tuning improve dispatch reliability?",
          answer: "Rewriting resource-heavy stored procedures and tuning indexes reduced wasted database reads during peak morning pours.",
        },
      ],
      cta: "Contact our engineering team to optimize your SQL Server workloads.",
      internal_links: ["[SQL Server Optimization Services](/services/sql-optimization)"],
      external_links: ["[Microsoft SQL Execution Plans](https://learn.microsoft.com/en-us/sql/relational-databases/performance/execution-plans)"],
    };

    const optimized = buildOptimizedCaseStudy(document, enhancement, baseline);

    expect(optimized.clean_body_markdown).toContain("# Scaling Acme Dispatch With SQL Server Optimization");
    expect(optimized.clean_body_markdown).toContain("- Rewrote heavy SQL Server stored procedures.");
    expect(optimized.clean_body_markdown).toContain("## Frequently Asked Questions");
    expect(optimized.applied_rewrites).toHaveLength(1);
    expect(optimized.applied_changes.length).toBeGreaterThanOrEqual(5);
    expect(optimized.score_projection.overall_projected).toBeGreaterThan(optimized.score_projection.overall_current);
    expect(optimized.score_projection.overall_delta).toBe(
      optimized.score_projection.overall_projected - optimized.score_projection.overall_current,
    );
    expect(optimized.score_projection.remaining_opportunities.some((item) => item.includes("verified numeric metric"))).toBe(true);
  });

  it("exports a valid styled DOCX with metadata table, headings, bullets, bold text, and hyperlinks", async () => {
    const buffer = await buildOptimizedDocx(
      {
        clean_body_markdown: [
          "# Scaling Ready-Mix Concrete Dispatch Software",
          "",
          "## Project Overview",
          "",
          "Truckast is a **mission-critical** platform. Read [Microsoft SQL docs](https://learn.microsoft.com/en-us/sql/) for details.",
          "",
          "• Concrete order management.",
          "• Dispatch operations.",
          "",
          "### Key Results",
          "",
          "- Fewer CPU spikes during peak pours.",
        ].join("\n"),
        score_projection: {
          overall_current: 72,
          overall_projected: 88,
          overall_delta: 16,
        },
      },
      {
        meta_title: "Scaling Ready-Mix Concrete Dispatch Software | Case Study",
        meta_description: "See how SQL Server optimization and .NET development support Truckast.",
        slug: "scaling-ready-mix-concrete-dispatch-software",
      },
    );

    expect(buffer.subarray(0, 2).toString("ascii")).toBe("PK");
    const parsed = await mammoth.convertToHtml({ buffer });
    expect(parsed.value).toContain("SEO METADATA SUMMARY");
    expect(parsed.value).toContain("72/100 → 88/100 (+16 pts)");
    expect(parsed.value).toContain("<h1><strong>Scaling Ready-Mix Concrete Dispatch Software</strong></h1>");
    expect(parsed.value).toContain("<h2><strong>Project Overview</strong></h2>");
    expect(parsed.value).toContain("<h3><strong>Key Results</strong></h3>");
    expect(parsed.value).toContain("<strong>mission-critical</strong>");
    expect(parsed.value).toContain("<li>Concrete order management.</li>");
    expect(parsed.value).toContain("<li>Fewer CPU spikes during peak pours.</li>");
    expect(parsed.value).toContain("https://learn.microsoft.com/en-us/sql/");

    // Re-uploading the exported DOCX preserves metadata, bullets, links, and clean paragraph structure
    const reparsed = await parseDocument("exported.docx", buffer);
    expect(reparsed.title).toBe("Scaling Ready-Mix Concrete Dispatch Software | Case Study");
    expect(reparsed.url_slug).toBe("/scaling-ready-mix-concrete-dispatch-software");
    expect(reparsed.links).toContain("https://learn.microsoft.com/en-us/sql/");
    expect(checkSeo(reparsed).signals.long_paragraph_count).toBe(0);
  });

  it("ignores bare calendar years as proof metrics and computes exact rubric facts", async () => {
    expect(candidateFacts("In 2024 we upgraded SQL Server 2019 and cut query time by 42% within 3 weeks.")).toEqual(["42%", "3 weeks"]);

    const doc = await parseDocument("balanced.md", Buffer.from([
      "Meta Title: Scaling Dispatch Software With SQL Server Optimization",
      "Meta Description: See how SQL Server optimization and .NET tuning cut CPU spikes by 42% across ready-mix concrete dispatch workflows in 3 weeks for enterprise teams.",
      "",
      "# Scaling Concrete Dispatch Software",
      "",
      "## The Challenge",
      "",
      "Regional dispatchers faced severe SQL Server CPU spikes and slow order loading during morning pours.",
      "",
      "## Our Approach",
      "",
      "We rewrote stored procedures and aligned [SQL optimization services](/services/sql-optimization) with [Microsoft SQL execution plan docs](https://learn.microsoft.com/en-us/sql/) and [related case studies](/case-studies).",
      "",
      "## Verified Results",
      "",
      "Query latency dropped by 42% within 3 weeks with zero production regressions.",
    ].join("\n")));

    const baseline = checkSeo(doc);
    const facts = computeRubricFacts(doc, baseline);

    expect(baseline.checks.find((c) => c.item.startsWith("Case study narrative"))?.status).toBe("pass");
    expect(baseline.checks.find((c) => c.item.startsWith("Internal and external links"))?.status).toBe("pass");
    expect(facts.meta.title_in_50_60).toBe(true);
    expect(facts.meta.description_in_140_160).toBe(true);
    expect(facts.links.internal_count).toBe(2);
    expect(facts.links.external_count).toBe(1);
    expect(facts.links.deterministic_points).toBe(70);
    expect(facts.content_structure.exact_score).toBe(100);
  });

  it("produces a 90+ optimized score and preserves 90+ rubric signals when the exported DOCX is re-uploaded", async () => {
    const messyDraft = [
      "Scaling Truckast Dispatch Platform",
      "",
      "Truckast faced major SQL Server CPU spikes during peak morning concrete pours across 45 regional dispatch sites, which slowed order screens for dispatchers, caused delayed truck scheduling, and forced teams to restart database jobs while handling over 1200 daily orders without clear index visibility across legacy stored procedures that had grown for years without query tuning or execution plan reviews.",
      "",
      "Our .NET and SQL Server engineering team audited execution plans, rewrote the heaviest stored procedures, and rebuilt missing composite indexes across the dispatch database, which lowered logical reads by 68% and cut peak CPU usage by 42% within 3 weeks while keeping zero downtime during live operations.",
      "",
      "Dispatchers now process morning pours reliably and plant managers can track deliveries in real time with faster reporting across every site.",
    ].join("\n");

    const sourceDoc = await parseDocument("messy.md", Buffer.from(messyDraft));
    const sourceBaseline = checkSeo(sourceDoc);
    const enhancement: Enhancement = {
      score: 48,
      score_breakdown: {
        meta_tags: { score: 0, rationale: "Missing meta title and description." },
        links: { score: 0, rationale: "No links found." },
        readability: { score: 40, rationale: "Long sentences and dense paragraphs." },
        content_quality: { score: 80, rationale: "Clear problem, approach, and metrics, slightly short." },
        content_structure: { score: 70, rationale: "Needs clear H2 sections." },
      },
      meta_title: "Truckast SQL Server Optimization | B2B Dispatch Case Study",
      meta_description: "See how SQL Server query tuning and .NET optimization cut peak CPU usage by 42% and logical reads by 68% across 45 concrete dispatch sites in 3 weeks.",
      slug: "truckast-sql-server-optimization",
      h1_suggestion: "How Truckast Cut SQL Server CPU Usage by 42%",
      seo_issues: [],
      rewritten_sections: [
        {
          section: "Outcome",
          location: "Outcome",
          before: "Dispatchers now process morning pours reliably and plant managers can track deliveries in real time with faster reporting across every site.",
          text: "Dispatchers now run peak morning pours without slowdowns. Plant managers track every truck clearly with fast site reports.",
          why: "Shortens the closing sentence for clear B2B readability.",
        },
      ],
      faqs: [
        {
          question: "How much did SQL Server CPU usage drop?",
          answer: "Peak SQL Server CPU usage dropped by 42% in 3 weeks. Logical reads also fell by 68% across core stored procedures.",
        },
        {
          question: "Were dispatch operations interrupted during the rollout?",
          answer: "No. The team tuned indexes and stored procedures with zero downtime across all 45 regional dispatch sites.",
        },
        {
          question: "Which technologies were optimized in this project?",
          answer: "The work focused on SQL Server execution plans, composite indexes, stored procedures, and the .NET dispatch backend.",
        },
      ],
      cta: "Ready to fix slow database queries? Talk with our engineering team to review your SQL Server workload.",
      internal_links: [],
      external_links: [],
    };

    const optimized = buildOptimizedCaseStudy(sourceDoc, enhancement, sourceBaseline);
    expect(optimized.score_projection.overall_projected).toBeGreaterThanOrEqual(90);

    const docxBuffer = await buildOptimizedDocx(optimized, enhancement);
    const reparsedDocx = await parseDocument("truckast-optimized.docx", docxBuffer);
    const reparsedBaseline = checkSeo(reparsedDocx);
    const reparsedFacts = computeRubricFacts(reparsedDocx, reparsedBaseline);

    expect(reparsedFacts.meta.title_in_50_60).toBe(true);
    expect(reparsedFacts.meta.description_in_140_160).toBe(true);
    expect(reparsedFacts.meta.max_score).toBe(100);
    expect(reparsedFacts.links.total_count).toBeGreaterThanOrEqual(3);
    expect(reparsedFacts.links.internal_count).toBeGreaterThanOrEqual(1);
    expect(reparsedFacts.links.external_count).toBeGreaterThanOrEqual(1);
    expect(reparsedFacts.links.max_score).toBe(100);
    expect(reparsedFacts.content_structure.exact_score).toBe(100);
    expect(reparsedBaseline.signals.long_paragraph_count).toBe(0);
    expect(reparsedBaseline.signals.long_sentence_count).toBe(0);
    expect(reparsedFacts.readability.exact_score).toBeGreaterThanOrEqual(85);

    const reparsedMaxOverall = Math.round(
      (reparsedFacts.meta.max_score
        + reparsedFacts.links.max_score
        + reparsedFacts.readability.exact_score
        + reparsedFacts.content_quality.max_score
        + reparsedFacts.content_structure.exact_score) / 5,
    );
    expect(reparsedMaxOverall).toBeGreaterThanOrEqual(90);
  });
});

describe("Gemini spike rotation and key/model failover", () => {
  const validAnalysis = JSON.stringify({
    locked_facts: ["Truckast"],
    intent: "Commercial investigation",
    primary_keywords: ["concrete dispatch software"],
  });

  function geminiOkResponse(payload = validAnalysis) {
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        candidates: [{ content: { parts: [{ text: payload }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
      }),
    };
  }

  it("resolves multiple valid keys and filters placeholders and deprecated models", () => {
    vi.stubEnv("GEMINI_API_KEY", "MY_GEMINI_API_KEY");
    vi.stubEnv("GEMINI_API_KEYS", "AIzaKeyAlpha123456, AIzaKeyBeta654321");
    vi.stubEnv("GEMINI_API_KEY_2", "AIzaKeyGamma987654");
    vi.stubEnv("GOOGLE_API_KEY", "");
    vi.stubEnv("GEMINI_MODELS", "gemini-2.0-flash, gemini-3.5-flash-lite, gemini-4-hydrogen");
    vi.stubEnv("GEMINI_MODEL", "");

    const keys = resolveGeminiApiKeys();
    expect(keys.map((k) => k.key)).toEqual(["AIzaKeyAlpha123456", "AIzaKeyBeta654321", "AIzaKeyGamma987654"]);
    expect(resolveGeminiModels()).toEqual(["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
  });

  it("routes concurrent spike requests away from occupied keys and models", async () => {
    vi.stubEnv("LLM_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEYS", "AIzaKeyOne11111111,AIzaKeyTwo22222222");
    vi.stubEnv("GEMINI_MODELS", "gemini-3.5-flash-lite,gemini-4-hydrogen");
    vi.stubEnv("GEMINI_MODEL", "");

    let releaseFirst: (() => void) | null = null;
    const seen: Array<{ url: string; key: string }> = [];

    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seen.push({ url, key: headers["x-goog-api-key"] });
      if (seen.length === 1) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return geminiOkResponse();
    }));

    const firstPromise = callStructured("analysis", "analyze", { id: 1 });
    await new Promise((r) => setTimeout(r, 15));
    const secondPromise = callStructured("analysis", "analyze", { id: 2 });
    await new Promise((r) => setTimeout(r, 15));
    releaseFirst?.();

    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(seen).toHaveLength(2);
    expect(first.keySlot).not.toBe(second.keySlot);
    expect(first.modelUsed).not.toBe(second.modelUsed);
  });

  it("automatically fails over across keys and models on 429 rate-limit and 503 overload spikes", async () => {
    vi.stubEnv("LLM_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEYS", "AIzaKeyBusy1111111,AIzaKeyFree2222222");
    vi.stubEnv("GEMINI_MODELS", "gemini-3.5-flash-lite,gemini-4-hydrogen");
    vi.stubEnv("GEMINI_MODEL", "");

    const attempts: Array<{ url: string; key: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      attempts.push({ url, key: headers["x-goog-api-key"] });
      if (attempts.length === 1) {
        return {
          ok: false,
          status: 429,
          headers: new Headers({ "retry-after": "30" }),
          json: async () => ({ error: { message: "RESOURCE_EXHAUSTED" } }),
        };
      }
      if (attempts.length === 2) {
        return {
          ok: false,
          status: 503,
          headers: new Headers(),
          json: async () => ({ error: { message: "Model overloaded" } }),
        };
      }
      return geminiOkResponse();
    }));

    const response = await callStructured<{ intent: string }>("analysis", "analyze", {});

    expect(attempts).toHaveLength(3);
    expect(response.result.intent).toBe("Commercial investigation");
    expect(response.modelUsed).toBe("gemini-4-hydrogen");
  });

  it("skips invalid API keys (403) and unsupported models (404) immediately", async () => {
    vi.stubEnv("LLM_PROVIDER", "gemini");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEYS", "AIzaBadKey00000000,AIzaGoodKey9999999");
    vi.stubEnv("GEMINI_MODELS", "gemini-3.5-flash-lite,gemini-4-hydrogen");
    vi.stubEnv("GEMINI_MODEL", "");

    const attempts: Array<{ url: string; key: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const key = headers["x-goog-api-key"];
      attempts.push({ url, key });
      if (key === "AIzaBadKey00000000") {
        return {
          ok: false,
          status: 403,
          headers: new Headers(),
          json: async () => ({ error: { message: "API key not valid" } }),
        };
      }
      if (url.includes("gemini-3.5-flash-lite")) {
        return {
          ok: false,
          status: 404,
          headers: new Headers(),
          json: async () => ({ error: { message: "Model not found" } }),
        };
      }
      return geminiOkResponse();
    }));

    const response = await callStructured("analysis", "analyze", {});

    expect(response.keySlot).toBe("key#2");
    expect(response.modelUsed).toBe("gemini-4-hydrogen");
    // Bad key was tried only once and skipped for the second model
    expect(attempts.filter((a) => a.key === "AIzaBadKey00000000")).toHaveLength(1);
  });
});


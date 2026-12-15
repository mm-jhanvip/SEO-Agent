import { extname, basename } from "node:path";
import { load } from "cheerio";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import type { Heading, ParsedDocument } from "../types.js";

export const SUPPORTED_EXTENSIONS = new Set([".pdf", ".docx", ".md", ".html", ".htm"]);

export class DocumentParseError extends Error {
  readonly stage: "file-validation" | "text-extraction";
  readonly statusCode: number;

  constructor(
    message: string,
    stage: "file-validation" | "text-extraction",
    statusCode: number = 400,
  ) {
    super(message);
    this.name = "DocumentParseError";
    this.stage = stage;
    this.statusCode = statusCode;
  }
}

const metadataPatterns: Array<[RegExp, "title" | "meta_description" | "url_slug"]> = [
  [/^(?:meta\s+)?title\s*:\s*(.*)$/i, "title"],
  [/^(?:meta\s+)?description\s*:\s*(.*)$/i, "meta_description"],
  [/^(?:url\s+)?slug\s*:\s*(.*)$/i, "url_slug"],
];

export function candidateFacts(text: string, limit = 60): string[] {
  const cleaned = text
    .replace(/\bPage\s+\d+\s+of\s+\d+\b/gi, " ")
    .replace(/^\s*\d{1,2}[.)]\s+/gm, " ");
  const matches = cleaned.match(
    /(?<![\w.])(?:[$€£]\s?\d[\d,]*(?:\.\d+)?%?|\d[\d,.]*(?:\s?%|\s?(?:x|k|m|b|million|billion|ms|sec|min|hr|hours|days|gb|tb|mb)\b)|\d{2,}(?:,\d{3})*(?:\.\d+)?)(?![\w.])/gi,
  ) ?? [];
  return [...new Set(matches.map((item) => item.trim()).filter(Boolean))].slice(0, limit);
}

function extractMetadata(blocks: string[]): {
  blocks: string[];
  title: string;
  metaDescription: string;
  urlSlug: string;
} {
  let title = "";
  let metaDescription = "";
  let urlSlug = "";
  const kept: string[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const body: string[] = [];
    let activeDescription = false;
    for (const line of lines) {
      if (/^SEO\s+METADATA(?:\s*[&/]\s*SEARCH\s+ARCHITECTURE|\s*\([^)]*\))?$/i.test(line)
        || /^(?:primary|secondary|long[- ]tail)\s+keywords\s*:/i.test(line)
        || /^Page\s+\d+\s+of\s+\d+$/i.test(line)) {
        activeDescription = false;
        continue;
      }
      let matched = false;
      for (const [pattern, field] of metadataPatterns) {
        const result = line.match(pattern);
        if (!result) continue;
        const value = result[1].trim();
        if (field === "title" && !title) title = value;
        if (field === "meta_description" && !metaDescription) metaDescription = value;
        if (field === "url_slug" && !urlSlug) urlSlug = value;
        activeDescription = field === "meta_description";
        matched = true;
        break;
      }
      if (matched) continue;
      if (activeDescription && metaDescription.length < 170 && !line.endsWith(":") && /^[a-z]/.test(line)) {
        metaDescription = `${metaDescription} ${line}`.trim();
      } else {
        activeDescription = false;
        body.push(line);
      }
    }
    if (body.length) kept.push(body.join("\n"));
  }
  return { blocks: kept, title, metaDescription, urlSlug };
}

function markdownDocument(raw: string): { text: string; headings: Heading[]; links: string[] } {
  const headings: Heading[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match) headings.push({ level: `h${match[1].length}`, text: match[2].trim() });
  }
  const links = [...new Set([...raw.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map((match) => match[1]))];
  const text = raw
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/[*_`~]/g, "");
  return { text, headings, links };
}

function inferHeadings(blocks: string[]): Heading[] {
  const headings: Heading[] = [];
  for (const block of blocks) {
    const candidate = block.replace(/\s+/g, " ").trim();
    if (candidate && candidate.length <= 110 && candidate.split(/\s+/).length <= 14
      && !/[.!?,;:]$/.test(candidate) && !/^[-*•\d]+[.)]\s/.test(candidate)) {
      headings.push({ level: headings.length ? "h2" : "h1", text: candidate });
    }
    if (headings.length >= 20) break;
  }
  return headings;
}

export async function parseDocument(filename: string, data: Buffer): Promise<ParsedDocument> {
  const extension = extname(filename).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    throw new DocumentParseError(
      `Unsupported file type: ${extension || "no extension"}. Upload a PDF, DOCX, Markdown, or HTML file.`,
      "file-validation",
      415,
    );
  }
  if (!data.length) {
    throw new DocumentParseError("The uploaded file is empty.", "file-validation");
  }
  if (extension === ".pdf" && !data.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
    throw new DocumentParseError("The file has a .pdf extension but no PDF header was found.", "file-validation");
  }

  let title = "";
  let metaDescription = "";
  let urlSlug = "";
  let headings: Heading[] = [];
  let links: string[] = [];
  let rawText = "";

  if (extension === ".pdf") {
    const parser = new PDFParse({ data });
    try {
      const parsed = await parser.getText();
      rawText = parsed.text;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown PDF parser error";
      throw new DocumentParseError(
        `Could not extract text from this PDF. It may be damaged, encrypted, or scanned without OCR. Parser detail: ${detail}`,
        "text-extraction",
      );
    } finally {
      await parser.destroy();
    }
  } else if (extension === ".docx") {
    let converted: Awaited<ReturnType<typeof mammoth.convertToHtml>>;
    try {
      converted = await mammoth.convertToHtml({ buffer: data });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown DOCX parser error";
      throw new DocumentParseError(
        `Could not extract text from this DOCX. Verify it is a valid, unencrypted Word document. Parser detail: ${detail}`,
        "text-extraction",
      );
    }
    const $ = load(converted.value);
    rawText = $("body").children().toArray()
      .map((element) => $(element).text().trim())
      .filter(Boolean)
      .join("\n\n") || $("body").text();
    headings = $("h1,h2,h3,h4,h5,h6").toArray().map((element) => ({
      level: element.tagName.toLowerCase(),
      text: $(element).text().trim(),
    })).filter((heading) => heading.text);
    links = [...new Set($("a[href]").toArray().map((element) => $(element).attr("href")?.trim() ?? "").filter(Boolean))];
  } else if (extension === ".html" || extension === ".htm") {
    const $ = load(data.toString("utf8"));
    title = $("title").first().text().trim();
    metaDescription = $('meta[name="description" i]').first().attr("content")?.trim() ?? "";
    headings = $("h1,h2,h3,h4,h5,h6").toArray().map((element) => ({
      level: element.tagName.toLowerCase(),
      text: $(element).text().trim(),
    })).filter((heading) => heading.text);
    links = [...new Set($("a[href]").toArray().map((element) => $(element).attr("href")?.trim() ?? "").filter(Boolean))];
    $("script,style,noscript,svg").remove();
    rawText = $("body").text();
  } else {
    const parsed = markdownDocument(data.toString("utf8").replace(/^\uFEFF/, ""));
    rawText = parsed.text;
    headings = parsed.headings;
    links = parsed.links;
  }

  const blocks = rawText.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const metadata = extractMetadata(blocks);
  title ||= metadata.title;
  metaDescription ||= metadata.metaDescription;
  urlSlug ||= metadata.urlSlug;
  const text = metadata.blocks.join("\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) {
    const message = extension === ".pdf"
      ? "No selectable text was found in the PDF. If it contains scanned pages, run OCR and upload the searchable PDF."
      : `No readable case-study text was found in the ${extension.slice(1).toUpperCase()} file.`;
    throw new DocumentParseError(message, "text-extraction");
  }

  const strippedPrefixes = ["seo metadata", "meta title:", "meta description:", "url slug:", "primary keywords:", "secondary keywords:"];
  headings = headings.filter((heading) => !strippedPrefixes.some((prefix) => heading.text.toLowerCase().startsWith(prefix)));
  if (!headings.length) headings = inferHeadings(metadata.blocks);

  return {
    filename: basename(filename),
    text,
    title,
    meta_description: metaDescription,
    url_slug: urlSlug,
    headings,
    links: [...new Set(links)],
    word_count: (text.match(/\b[\w'-]+\b/g) ?? []).length,
  };
}

export function sliceForLlm(document: ParsedDocument, lockedFacts: string[] = []) {
  const words = document.text.split(/\s+/).filter(Boolean);
  const intro = words.slice(0, 250).join(" ");
  const tail = words.length <= 250 ? "" : words.length <= 450
    ? words.slice(250).join(" ")
    : words.slice(-200).join(" ");
  const metricExcerpts: string[] = [];
  if (words.length > 450) {
    const middle = words.slice(250, -200).join(" ");
    for (const sentence of middle.split(/(?<=[.!?])\s+/)) {
      if (candidateFacts(sentence, 1).length) metricExcerpts.push(sentence.split(/\s+/).slice(0, 32).join(" "));
      if (metricExcerpts.length === 5) break;
    }
  }
  return {
    headings: document.headings.slice(0, 15),
    intro,
    tail,
    metric_excerpts: metricExcerpts,
    locked_facts: lockedFacts.slice(0, 60),
  };
}

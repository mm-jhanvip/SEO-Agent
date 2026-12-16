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

const BARE_YEAR_RE = /^(?:199\d|20[0-3]\d)$/;

export function candidateFacts(text: string, limit = 60): string[] {
  const cleaned = text
    .replace(/\bPage\s+\d+\s+of\s+\d+\b/gi, " ")
    .replace(/^\s*\d{1,2}[.)]\s+/gm, " ");
  const matches = cleaned.match(
    /(?<![\w.])(?:[$€£]\s?\d[\d,]*(?:\.\d+)?%?(?![\w.])|\d[\d,.]*\s?%(?![\w.])|\d[\d,.]*\s?(?:x|k|m|b|million|billion|ms|sec|secs|seconds|min|mins|minutes|hr|hrs|hours|days|weeks|months|years|gb|tb|mb|users|customers|clients|queries|orders|requests|sites|trucks)\b(?!\w)|\d{2,}(?:,\d{3})*(?:\.\d+)?(?![\w.]))/gi,
  ) ?? [];
  return [...new Set(
    matches
      .map((item) => item.trim())
      .filter((item) => Boolean(item) && !BARE_YEAR_RE.test(item)),
  )].slice(0, limit);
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
  const mdLinks = [...raw.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map((match) => match[1].trim());
  const bareUrls = [...raw.matchAll(/(?<!\()https?:\/\/[^\s)<>]+/gi)].map((match) => match[0].replace(/[.,;:!?]+$/, ""));
  const links = [...new Set([...mdLinks, ...bareUrls].filter(Boolean))];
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

type PdfSpan = { str: string; x: number; y: number; width: number; height: number; fontName: string };
type PdfLine = {
  page: number;
  y: number;
  xStart: number;
  xEnd: number;
  height: number;
  text: string;
  isBullet: boolean;
  isMetadata: boolean;
};

const BULLET_LINE_RE = /^(?:[•▪◦‣●○■□◆◇►▶]|[-*–—]\s+)/;
const PAGE_NUMBER_RE = /^(?:\d{1,4}|page\s+\d+(?:\s+of\s+\d+)?|--\s*\d+\s+of\s+\d+\s*--)$/i;

function isMetadataLine(text: string): boolean {
  return metadataPatterns.some(([pattern]) => pattern.test(text));
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

type PdfTextItemLike = {
  str?: unknown;
  transform?: unknown;
  width?: unknown;
  height?: unknown;
  fontName?: unknown;
};

type PdfPageLike = {
  getViewport(options: { scale: number }): { height: number };
  getAnnotations(): Promise<Array<{ url?: unknown }>>;
  getTextContent(): Promise<{ items: PdfTextItemLike[] }>;
};

type PdfDocumentLike = {
  numPages: number;
  getPage(pageIndex: number): Promise<PdfPageLike>;
};

async function extractPdfLayout(data: Buffer): Promise<{ text: string; headings: Heading[]; links: string[] }> {
  const parser = new PDFParse({ data });
  try {
    const loader = parser as unknown as { load?: () => Promise<PdfDocumentLike> };
    if (typeof loader.load !== "function") {
      const fallback = await parser.getText();
      return { text: fallback.text, headings: [], links: [] };
    }
    const doc = await loader.load();
    const lines: PdfLine[] = [];
    const links: string[] = [];

    for (let pageIndex = 1; pageIndex <= doc.numPages; pageIndex += 1) {
      const page = await doc.getPage(pageIndex);
      const viewport = page.getViewport({ scale: 1 });
      const pageHeight = viewport.height || 792;

      try {
        const annotations = await page.getAnnotations();
        for (const annotation of annotations) {
          const url = typeof annotation?.url === "string" ? annotation.url.trim() : "";
          if (url && (/^https?:\/\//i.test(url) || (url.startsWith("/") && !url.startsWith("//")))) {
            links.push(url);
          }
        }
      } catch {
        // Ignore annotation read errors on PDFs without link dictionaries
      }

      const content = await page.getTextContent();
      const spans: PdfSpan[] = [];
      for (const item of content.items) {
        if (!item || typeof item !== "object" || !("str" in item)) continue;
        const raw = typeof item.str === "string" ? item.str : "";
        if (!raw.trim()) continue;
        const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
        const height = Math.abs(Number(item.height) || Math.hypot(Number(transform[2]) || 0, Number(transform[3]) || 0) || 10);
        spans.push({
          str: raw,
          x: Number(transform[4]) || 0,
          y: Number(transform[5]) || 0,
          width: Math.abs(Number(item.width) || 0),
          height,
          fontName: typeof item.fontName === "string" ? item.fontName : "",
        });
      }

      // Group spans into visual lines by Y proximity, top-to-bottom (descending Y)
      spans.sort((left, right) => (right.y - left.y) || (left.x - right.x));
      const grouped: PdfSpan[][] = [];
      for (const span of spans) {
        const bucket = grouped.find((group) => {
          const ref = group[0];
          return Math.abs(ref.y - span.y) <= Math.max(2, Math.min(ref.height, span.height) * 0.45);
        });
        if (bucket) bucket.push(span);
        else grouped.push([span]);
      }

      const pageLines: PdfLine[] = [];
      for (const group of grouped) {
        group.sort((left, right) => left.x - right.x);
        let text = "";
        let prevEnd = 0;
        let maxHeight = 0;
        let weightedHeightSum = 0;
        let charCount = 0;

        for (const span of group) {
          const piece = span.str;
          const trimmedLen = piece.trim().length;
          if (span.height > maxHeight) maxHeight = span.height;
          weightedHeightSum += span.height * Math.max(1, trimmedLen);
          charCount += Math.max(1, trimmedLen);

          if (!text) {
            text = piece;
          } else {
            const gap = span.x - prevEnd;
            const needsSpace = !/\s$/.test(text) && !/^\s/.test(piece)
              && (gap > span.height * 0.12 || BULLET_LINE_RE.test(text.trim()));
            text += (needsSpace ? " " : "") + piece;
          }
          prevEnd = Math.max(prevEnd, span.x + span.width);
        }

        const cleaned = text.replace(/\s+/g, " ").trim();
        if (!cleaned) continue;
        const avgY = group.reduce((sum, span) => sum + span.y, 0) / group.length;
        const lineHeight = charCount ? weightedHeightSum / charCount : maxHeight;
        const nearVerticalEdge = avgY < 60 || avgY > pageHeight - 45;
        if (nearVerticalEdge && PAGE_NUMBER_RE.test(cleaned)) continue;

        pageLines.push({
          page: pageIndex,
          y: avgY,
          xStart: group[0].x,
          xEnd: prevEnd,
          height: lineHeight,
          text: cleaned,
          isBullet: BULLET_LINE_RE.test(cleaned),
          isMetadata: isMetadataLine(cleaned),
        });
      }

      pageLines.sort((left, right) => right.y - left.y);
      lines.push(...pageLines);
    }

    if (!lines.length) {
      const fallback = await parser.getText();
      return { text: fallback.text, headings: [], links: [...new Set(links)] };
    }

    // Determine dominant body font size (weighted by character count)
    const sizeWeights = new Map<number, number>();
    for (const line of lines) {
      const bucket = roundHalf(line.height);
      sizeWeights.set(bucket, (sizeWeights.get(bucket) ?? 0) + line.text.length);
    }
    let bodyHeight = 10.5;
    let bestWeight = -1;
    for (const [size, weight] of sizeWeights.entries()) {
      if (weight > bestWeight) {
        bestWeight = weight;
        bodyHeight = size;
      }
    }

    // Estimate normal intra-paragraph line step from consecutive body lines
    const bodyGaps: number[] = [];
    for (let index = 1; index < lines.length; index += 1) {
      const prev = lines[index - 1];
      const curr = lines[index];
      if (prev.page !== curr.page) continue;
      if (Math.abs(roundHalf(prev.height) - bodyHeight) > 0.6) continue;
      if (Math.abs(roundHalf(curr.height) - bodyHeight) > 0.6) continue;
      if (prev.isBullet || curr.isBullet || prev.isMetadata || curr.isMetadata) continue;
      const gap = prev.y - curr.y;
      if (gap >= bodyHeight * 0.9 && gap <= bodyHeight * 2.2) bodyGaps.push(gap);
    }
    const sortedGaps = [...bodyGaps].sort((left, right) => left - right);
    const typicalLineStep = sortedGaps.length
      ? sortedGaps[Math.floor(sortedGaps.length * 0.35)]
      : bodyHeight * 1.45;
    const paragraphGapThreshold = Math.max(bodyHeight * 1.55, typicalLineStep * 1.18);

    // Estimate typical right margin for detecting wrapped vs ended lines
    const bodyRightEdges = lines
      .filter((line) => Math.abs(roundHalf(line.height) - bodyHeight) <= 0.6 && !line.isBullet && line.text.length > 40)
      .map((line) => line.xEnd);
    const typicalRightEdge = bodyRightEdges.length ? median(bodyRightEdges) : 0;

    // Identify heading font sizes strictly larger than body font size
    const headingLineFlags = lines.map((line) =>
      roundHalf(line.height) >= bodyHeight + 0.75
      && !line.isBullet
      && !line.isMetadata
      && line.text.length <= 140
      && line.text.split(/\s+/).length <= 18
      && !/[.;,]$/.test(line.text),
    );
    const distinctHeadingSizes = [...new Set(
      lines.filter((_line, index) => headingLineFlags[index]).map((line) => roundHalf(line.height)),
    )].sort((left, right) => right - left);

    const blocks: string[] = [];
    const headings: Heading[] = [];
    let currentLines: string[] = [];
    let currentIsHeading = false;
    let currentHeadingSize = 0;
    let currentIsBulletList = false;

    const flushBlock = () => {
      if (!currentLines.length) return;
      if (currentIsBulletList) {
        blocks.push(currentLines.join("\n"));
      } else {
        const joined = currentLines.join(" ").replace(/\s+/g, " ").trim();
        if (joined) {
          blocks.push(joined);
          if (currentIsHeading) {
            const rank = Math.max(0, distinctHeadingSizes.indexOf(currentHeadingSize));
            const level = `h${Math.min(6, rank + 1)}`;
            headings.push({ level, text: joined });
          }
        }
      }
      currentLines = [];
      currentIsHeading = false;
      currentHeadingSize = 0;
      currentIsBulletList = false;
    };

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const prev = index > 0 ? lines[index - 1] : null;
      const isHeading = headingLineFlags[index];
      const roundedHeight = roundHalf(line.height);

      if (!prev) {
        currentLines.push(line.text);
        currentIsHeading = isHeading;
        currentHeadingSize = roundedHeight;
        currentIsBulletList = line.isBullet;
        continue;
      }

      const samePage = prev.page === line.page;
      const gap = samePage ? prev.y - line.y : Number.POSITIVE_INFINITY;
      const prevWasHeading = headingLineFlags[index - 1];
      const sameHeadingBlock = isHeading && prevWasHeading && samePage
        && roundedHeight === roundHalf(prev.height)
        && gap <= line.height * 1.6;

      if (sameHeadingBlock) {
        currentLines.push(line.text);
        continue;
      }

      // Bullet list continuation (either another bullet item or a wrapped line of the previous bullet)
      if (currentIsBulletList) {
        const wrappedBulletContinuation = samePage && !line.isBullet && !isHeading && !line.isMetadata
          && line.xStart > prev.xStart + 4 && gap <= paragraphGapThreshold;
        if (wrappedBulletContinuation) {
          currentLines[currentLines.length - 1] = `${currentLines[currentLines.length - 1]} ${line.text}`;
          continue;
        }
        const nextBulletInSameList = samePage && line.isBullet && gap <= Math.max(paragraphGapThreshold * 1.15, bodyHeight * 2.1);
        if (nextBulletInSameList) {
          currentLines.push(line.text);
          continue;
        }
        flushBlock();
        currentLines.push(line.text);
        currentIsHeading = isHeading;
        currentHeadingSize = roundedHeight;
        currentIsBulletList = line.isBullet;
        continue;
      }

      const shortEndedPreviousLine = typicalRightEdge > 0
        && prev.xEnd < typicalRightEdge - 55
        && /[.!?:]$/.test(prev.text)
        && !prev.isMetadata;

      const startsNewBlock = !samePage
        || isHeading
        || prevWasHeading
        || line.isBullet
        || line.isMetadata
        || gap > paragraphGapThreshold
        || shortEndedPreviousLine;

      if (startsNewBlock) {
        flushBlock();
        currentLines.push(line.text);
        currentIsHeading = isHeading;
        currentHeadingSize = roundedHeight;
        currentIsBulletList = line.isBullet;
      } else {
        currentLines.push(line.text);
      }
    }
    flushBlock();

    return {
      text: blocks.join("\n\n"),
      headings,
      links: [...new Set(links)],
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown PDF parser error";
    throw new DocumentParseError(
      `Could not extract text from this PDF. It may be damaged, encrypted, or scanned without OCR. Parser detail: ${detail}`,
      "text-extraction",
    );
  } finally {
    await parser.destroy().catch(() => {});
  }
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
    const parsedPdf = await extractPdfLayout(data);
    rawText = parsedPdf.text;
    headings = parsedPdf.headings;
    links = parsedPdf.links;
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
    const docxBlocks: string[] = [];
    $("body").children().each((_idx, element) => {
      const tag = element.tagName?.toLowerCase() ?? "";
      if (tag === "ul" || tag === "ol") {
        const items = $(element)
          .find("li")
          .toArray()
          .map((li) => `- ${$(li).text().replace(/\s+/g, " ").trim()}`)
          .filter((line) => line.length > 2);
        if (items.length) docxBlocks.push(items.join("\n"));
      } else if (tag === "table") {
        const rows = $(element)
          .find("tr")
          .toArray()
          .map((tr) => {
            const cells = $(tr).find("th,td").toArray().map((cell) => $(cell).text().replace(/\s+/g, " ").trim()).filter(Boolean);
            if (cells.length === 2 && /^(?:meta\s+title|meta\s+description|url\s+slug|seo\s+score\s+projection)$/i.test(cells[0])) {
              if (/^seo\s+score\s+projection$/i.test(cells[0])) return "";
              return `${cells[0]}: ${cells[1]}`;
            }
            return cells.join(" — ");
          })
          .filter(Boolean);
        if (rows.length) docxBlocks.push(rows.join("\n"));
      } else {
        const blockText = $(element).text().replace(/\s+/g, " ").trim();
        if (blockText && !/^SEO\s+METADATA\s+SUMMARY$/i.test(blockText)) docxBlocks.push(blockText);
      }
    });
    rawText = docxBlocks.join("\n\n") || $("body").text();
    headings = $("h1,h2,h3,h4,h5,h6").toArray().map((element) => ({
      level: element.tagName.toLowerCase(),
      text: $(element).text().trim(),
    })).filter((heading) => heading.text);
    const hrefLinks = $("a[href]").toArray().map((element) => $(element).attr("href")?.trim() ?? "").filter(Boolean);
    const relativePathMatches = [...rawText.matchAll(/\(\s*(\/[a-z0-9][a-z0-9/_-]*)\s*\)/gi)].map((match) => match[1].trim());
    links = [...new Set([...hrefLinks, ...relativePathMatches])];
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

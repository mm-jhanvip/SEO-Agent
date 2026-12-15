import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import type { Enhancement, ParsedDocument } from "../types.js";
import { generateJsonLd } from "./scorer.js";

function applyRewrite(body: string, before: string, after: string): { body: string; matched: boolean } {
  const original = before.trim();
  const replacement = after.trim();
  if (!original || !replacement) return { body, matched: false };
  const exactIndex = body.indexOf(original);
  if (exactIndex >= 0) {
    return { body: `${body.slice(0, exactIndex)}${replacement}${body.slice(exactIndex + original.length)}`, matched: true };
  }
  const escapedWords = original.split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(escapedWords.join("\\s+"));
  const match = pattern.exec(body);
  if (!match || match.index === undefined) return { body, matched: false };
  return {
    body: `${body.slice(0, match.index)}${replacement}${body.slice(match.index + match[0].length)}`,
    matched: true,
  };
}

function restoreHeadings(text: string, headings: ParsedDocument["headings"], h1Suggestion: string): string {
  const headingMap = new Map(headings.map((item) => [item.text.toLowerCase(), Number(item.level.slice(1))]));
  const hasH1 = headings.some((item) => item.level === "h1");
  const blocks = text.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean).map((block) => {
    const plain = block.replace(/^#{1,6}\s+/, "").trim();
    const level = headingMap.get(plain.toLowerCase());
    if (!level) return block;
    return `#`.repeat(level === 1 && h1Suggestion ? 1 : level) + ` ${level === 1 && h1Suggestion ? h1Suggestion.trim() : plain}`;
  });
  let assembled = blocks.join("\n\n");
  if (!hasH1 && h1Suggestion.trim()) assembled = `# ${h1Suggestion.trim()}\n\n${assembled}`.trim();
  return assembled;
}

function extractUrls(items: string[]): string[] {
  const matches = items.flatMap((item) => item.match(/https?:\/\/\S+|\/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=-]+/g) ?? []);
  return [...new Set(matches.map((item) => item.replace(/[.,);]+$/, "")))];
}

export function buildOptimizedCaseStudy(
  document: ParsedDocument,
  enhancement: Enhancement,
) {
  let body = document.text.trim();
  const applied: Array<{ location: string; before: string; after: string }> = [];
  const unmatched: Array<{ location: string; before: string; after: string }> = [];
  for (const rewrite of enhancement.rewritten_sections) {
    const result = applyRewrite(body, rewrite.before, rewrite.text);
    body = result.body;
    const item = {
      location: rewrite.location || rewrite.section || "Section",
      before: rewrite.before,
      after: rewrite.text,
    };
    (result.matched ? applied : unmatched).push(item);
  }
  let markdownBody = restoreHeadings(body, document.headings, enhancement.h1_suggestion);
  const faqs = enhancement.faqs.filter((faq) => faq.question.trim() && faq.answer.trim());
  if (faqs.length) {
    markdownBody += `\n\n## Frequently Asked Questions\n\n${faqs.map((faq) => `### ${faq.question.trim()}\n\n${faq.answer.trim()}`).join("\n\n")}`;
  }
  if (enhancement.internal_links.length && !document.links.length) {
    markdownBody += `\n\n## Related Resources\n\n${enhancement.internal_links.slice(0, 3).map((item) => `- ${item}`).join("\n")}`;
  }
  if (enhancement.cta.trim()) markdownBody += `\n\n## Next Steps\n\n${enhancement.cta.trim()}`;

  const parsedHeadings = markdownBody.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    return match ? [{ level: `h${match[1].length}`, text: match[2].trim() }] : [];
  });
  const combinedLinks = [...new Set([...document.links, ...extractUrls(enhancement.internal_links)])];
  const plainBody = markdownBody.replace(/^#{1,6}\s+/gm, "");
  const syntheticDocument: ParsedDocument = {
    ...document,
    title: enhancement.meta_title || document.title,
    meta_description: enhancement.meta_description || document.meta_description,
    url_slug: enhancement.slug || document.url_slug,
    text: plainBody,
    headings: parsedHeadings,
    links: combinedLinks,
    word_count: (plainBody.match(/\b[\w'-]+\b/g) ?? []).length,
  };
  const jsonLd = generateJsonLd(syntheticDocument, enhancement);
  const publishMarkdown = [
    "---",
    `title: "${enhancement.meta_title}"`,
    `description: "${enhancement.meta_description}"`,
    `slug: "${enhancement.slug}"`,
    "---",
    "",
    markdownBody,
    "",
    "<!-- Structured Data (JSON-LD) -->",
    jsonLd,
  ].join("\n");
  return {
    publish_markdown: publishMarkdown,
    clean_body_markdown: markdownBody,
    applied_rewrites: applied,
    unmatched_rewrites: unmatched,
    word_count: syntheticDocument.word_count,
  };
}

function formattedParagraph(text: string): Paragraph {
  const runs: TextRun[] = [];
  for (const part of text.split(/(\*\*[^*]+\*\*)/g)) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      runs.push(new TextRun({ text: part.slice(2, -2), bold: true }));
    } else {
      runs.push(new TextRun(part));
    }
  }
  return new Paragraph({ children: runs });
}

export async function buildOptimizedDocx(
  optimized: { clean_body_markdown?: string },
  enhancement: Pick<Enhancement, "meta_title" | "meta_description" | "slug">,
): Promise<Buffer> {
  const paragraphs: Paragraph[] = [
    new Paragraph({ children: [new TextRun({ text: `Title: ${enhancement.meta_title}`, bold: true })] }),
    new Paragraph(`Meta Description: ${enhancement.meta_description}`),
    new Paragraph(`URL Slug: ${enhancement.slug}`),
    new Paragraph(""),
  ];
  for (const block of (optimized.clean_body_markdown ?? "").split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean)) {
    if (block.startsWith("# ")) paragraphs.push(new Paragraph({ text: block.slice(2), heading: HeadingLevel.HEADING_1 }));
    else if (block.startsWith("## ")) paragraphs.push(new Paragraph({ text: block.slice(3), heading: HeadingLevel.HEADING_2 }));
    else if (block.startsWith("### ")) paragraphs.push(new Paragraph({ text: block.slice(4), heading: HeadingLevel.HEADING_3 }));
    else if (block.startsWith("- ")) {
      for (const line of block.split(/\r?\n/)) {
        paragraphs.push(new Paragraph({ text: line.replace(/^-+\s*/, ""), bullet: { level: 0 } }));
      }
    } else paragraphs.push(formattedParagraph(block));
  }
  return Packer.toBuffer(new Document({ sections: [{ children: paragraphs }] }));
}

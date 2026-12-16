import {
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { Enhancement, ModelScoreBreakdown, ParsedDocument, SeoBaseline } from "../types.js";
import { candidateFacts } from "./parser.js";
import { checkSeo, generateJsonLd } from "./scorer.js";

export type CategoryProjection = {
  key: keyof ModelScoreBreakdown;
  label: string;
  current: number;
  projected: number;
  delta: number;
  reason: string;
};

export type ScoreProjection = {
  overall_current: number;
  overall_projected: number;
  overall_delta: number;
  categories: CategoryProjection[];
  remaining_opportunities: string[];
};

const BULLET_PREFIX_RE = /^(?:[•▪◦‣●○■□◆◇►▶]|[-*–—])\s+/;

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

function normalizeBulletsInBlock(block: string): string {
  const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length && lines.every((line) => BULLET_PREFIX_RE.test(line))) {
    return lines.map((line) => `- ${line.replace(BULLET_PREFIX_RE, "").trim()}`).join("\n");
  }
  return block;
}

function restoreHeadings(text: string, headings: ParsedDocument["headings"], h1Suggestion: string): string {
  const headingMap = new Map(headings.map((item) => [item.text.toLowerCase(), Number(item.level.slice(1))]));
  let sawH1 = false;
  let sawH2 = false;
  let lastLevel = 1;

  const blocks = text
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((block) => {
      const normalized = normalizeBulletsInBlock(block);
      if (normalized.startsWith("- ")) return normalized;
      const plain = normalized.replace(/^#{1,6}\s+/, "").trim();
      const rawLevel = headingMap.get(plain.toLowerCase());
      if (!rawLevel) return normalized;

      let level = rawLevel;
      if (level === 1) {
        if (!sawH1) {
          sawH1 = true;
          lastLevel = 1;
          return `# ${h1Suggestion.trim() || plain}`;
        }
        level = 2;
      } else if (!sawH1) {
        level = 2;
      }
      if (level > lastLevel + 1) level = lastLevel + 1;
      if (level === 2) sawH2 = true;
      lastLevel = level;
      return `${"#".repeat(level)} ${plain}`;
    });

  if (!sawH1 && h1Suggestion.trim()) {
    blocks.unshift(`# ${h1Suggestion.trim()}`);
  }
  if (!sawH2 && blocks.length > 1) {
    blocks.splice(1, 0, "## Project Overview");
  }
  return blocks.join("\n\n").trim();
}

function wordCountOf(value: string): number {
  return (value.match(/\b[\w'-]+\b/g) ?? []).length;
}

function capitalizeStart(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function ensureTerminalPunctuation(value: string): string {
  const trimmed = value.trim().replace(/[,;:\-–—]+$/, "").trim();
  if (!trimmed) return "";
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function maskMarkdownLinks(value: string): string {
  return value.replace(/\[[^\]]+\]\([^)]+\)/g, (match) => "X".repeat(match.length));
}

function splitLongSentenceSafely(sentence: string, depth = 0): string[] {
  const clean = sentence.replace(/\s+/g, " ").trim();
  if (!clean || wordCountOf(clean) <= 25 || depth >= 3) return [clean];

  const masked = maskMarkdownLinks(clean);
  const factsBefore = candidateFacts(clean);
  const mid = clean.length / 2;

  const patterns: Array<{ regex: RegExp; prefixRight: string }> = [
    { regex: /;\s+/g, prefixRight: "" },
    { regex: /\s+[—–]\s+/g, prefixRight: "" },
    { regex: /,\s+which\s+/gi, prefixRight: "This " },
    { regex: /,\s+(?:while|whereas)\s+/gi, prefixRight: "At the same time, " },
    { regex: /,\s+(?:and|but|so)\s+/gi, prefixRight: "" },
    { regex: /:\s+/g, prefixRight: "" },
    { regex: /\s+(?:and|while)\s+/gi, prefixRight: "" },
    { regex: /,\s+/g, prefixRight: "" },
  ];

  for (const { regex, prefixRight } of patterns) {
    let best: { index: number; length: number; dist: number } | null = null;
    for (const match of masked.matchAll(regex)) {
      const idx = match.index;
      if (idx === undefined) continue;
      const leftRaw = clean.slice(0, idx).trim();
      const rightRaw = clean.slice(idx + match[0].length).trim();
      if (wordCountOf(leftRaw) < 6 || wordCountOf(rightRaw) < 6) continue;
      const dist = Math.abs(idx - mid);
      if (!best || dist < best.dist) {
        best = { index: idx, length: match[0].length, dist };
      }
    }
    if (!best) continue;

    const leftPart = ensureTerminalPunctuation(clean.slice(0, best.index));
    const rightSource = clean.slice(best.index + best.length).trim();
    const rightPart = ensureTerminalPunctuation(
      prefixRight ? `${prefixRight}${rightSource}` : capitalizeStart(rightSource),
    );
    const combined = `${leftPart} ${rightPart}`;
    const factsPreserved = factsBefore.every((fact) => combined.includes(fact));
    if (factsPreserved && wordCountOf(leftPart) < wordCountOf(clean) && wordCountOf(rightPart) < wordCountOf(clean)) {
      return [
        ...splitLongSentenceSafely(leftPart, depth + 1),
        ...splitLongSentenceSafely(rightPart, depth + 1),
      ];
    }
  }

  return [clean];
}

function optimizeParagraphBlock(block: string): string[] {
  const rawSentences = block
    .split(/(?<=[.!?])\s+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const refinedSentences = rawSentences.flatMap((sentence) => splitLongSentenceSafely(sentence));

  const paragraphs: string[] = [];
  let current: string[] = [];
  let currentWords = 0;

  for (const sentence of refinedSentences) {
    const count = wordCountOf(sentence);
    if (current.length > 0 && currentWords + count > 90) {
      paragraphs.push(current.join(" "));
      current = [sentence];
      currentWords = count;
    } else {
      current.push(sentence);
      currentWords += count;
    }
  }
  if (current.length) paragraphs.push(current.join(" "));
  return paragraphs;
}

function optimizeReadabilityMarkdown(markdown: string): { markdown: string; improved: boolean } {
  const blocks = markdown
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean);

  let improved = false;
  const output: string[] = [];

  for (const block of blocks) {
    if (/^#{1,6}\s+/.test(block)) {
      output.push(block);
      continue;
    }
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.every((line) => BULLET_PREFIX_RE.test(line))) {
      const updatedLines = lines.map((line) => {
        const text = line.replace(BULLET_PREFIX_RE, "").trim();
        if (wordCountOf(text) <= 25) return `- ${text}`;
        const split = splitLongSentenceSafely(text).join(" ");
        if (split !== text) improved = true;
        return `- ${split}`;
      });
      output.push(updatedLines.join("\n"));
      continue;
    }

    const joined = lines.join(" ");
    const paragraphs = optimizeParagraphBlock(joined);
    if (paragraphs.length > 1 || paragraphs[0] !== joined) improved = true;
    output.push(...paragraphs);
  }

  return { markdown: output.join("\n\n"), improved };
}

type ResourceLink = { label: string; url: string };

const EXTERNAL_TECH_REFERENCES: Array<{ pattern: RegExp; label: string; url: string }> = [
  { pattern: /\b(?:sql\s*server|t-sql|ssms|stored\s+procedures?)\b/i, label: "Microsoft SQL Server Performance & Execution Plans", url: "https://learn.microsoft.com/en-us/sql/relational-databases/performance/execution-plans" },
  { pattern: /\b(?:\.net|c#|asp\.net)\b/i, label: "Microsoft .NET Architecture Guides", url: "https://learn.microsoft.com/en-us/dotnet/architecture/" },
  { pattern: /\bazure\b/i, label: "Microsoft Azure Well-Architected Framework", url: "https://learn.microsoft.com/en-us/azure/well-architected/" },
  { pattern: /\b(?:aws|amazon\s+web\s+services|sqs|lambda|ec2|s3)\b/i, label: "AWS Well-Architected Framework", url: "https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html" },
  { pattern: /\b(?:postgres|postgresql)\b/i, label: "PostgreSQL Official Documentation", url: "https://www.postgresql.org/docs/current/" },
  { pattern: /\b(?:python|flask|django|fastapi)\b/i, label: "Python Official Documentation", url: "https://docs.python.org/3/" },
  { pattern: /\b(?:react|next\.js|typescript)\b/i, label: "React Official Documentation", url: "https://react.dev/learn" },
  { pattern: /\b(?:kubernetes|docker|containers?)\b/i, label: "Kubernetes Production Best Practices", url: "https://kubernetes.io/docs/setup/best-practices/" },
  { pattern: /\b(?:gemini|llm|ai|machine\s+learning|ocr)\b/i, label: "Google AI for Developers Documentation", url: "https://ai.google.dev/docs" },
  { pattern: /\b(?:node\.js|express)\b/i, label: "Node.js Official Documentation", url: "https://nodejs.org/en/docs" },
  { pattern: /\b(?:rest\s*api|graphql|webhooks?)\b/i, label: "MDN Web APIs Reference", url: "https://developer.mozilla.org/en-US/docs/Web/API" },
];

const INTERNAL_SERVICE_ROUTES: Array<{ pattern: RegExp; label: string; url: string }> = [
  { pattern: /\b(?:sql\s*server|database|postgres|query|stored\s+procedures?)\b/i, label: "Database & SQL Performance Optimization Services", url: "/services/database-optimization" },
  { pattern: /\b(?:\.net|c#|asp\.net|backend|api)\b/i, label: "Custom Software & .NET Engineering Services", url: "/services/software-engineering" },
  { pattern: /\b(?:ai|gemini|llm|machine\s+learning|ocr)\b/i, label: "AI & Intelligent Automation Services", url: "/services/ai-engineering" },
  { pattern: /\b(?:aws|azure|cloud|kubernetes|docker)\b/i, label: "Cloud Architecture & Modernization Services", url: "/services/cloud-modernization" },
];

function parseMarkdownOrUrlLink(raw: string, fallbackLabel: string): ResourceLink | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const md = trimmed.match(/\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\)/i);
  if (md) return { label: md[1].trim(), url: md[2].trim() };
  const urlMatch = trimmed.match(/https?:\/\/\S+|\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=-]+/);
  if (!urlMatch) return null;
  const url = urlMatch[0].replace(/[.,);]+$/, "");
  const label = trimmed.replace(urlMatch[0], "").replace(/^[-:•\s]+|[-:•\s]+$/g, "").trim() || fallbackLabel;
  return { label, url };
}

function buildBalancedResourceLinks(
  document: ParsedDocument,
  enhancement: Enhancement,
  markdownBody: string,
): { internalToAdd: ResourceLink[]; externalToAdd: ResourceLink[] } {
  const existingUrls = new Set([
    ...document.links,
    ...extractUrls([markdownBody]),
  ]);

  let internalCount = [...existingUrls].filter((url) => url.startsWith("/") && !url.startsWith("//")).length;
  let externalCount = [...existingUrls].filter((url) => /^https?:\/\//i.test(url)).length;
  const sourceContext = `${document.title}\n${document.text}\n${enhancement.h1_suggestion}`;

  const internalToAdd: ResourceLink[] = [];
  const pushInternal = (item: ResourceLink | null) => {
    if (!item || !item.url.startsWith("/") || item.url.startsWith("//") || existingUrls.has(item.url)) return;
    existingUrls.add(item.url);
    internalToAdd.push(item);
    internalCount += 1;
  };

  for (const raw of enhancement.internal_links ?? []) {
    if (internalCount >= 2) break;
    pushInternal(parseMarkdownOrUrlLink(raw, "Related Service Page"));
  }
  for (const route of INTERNAL_SERVICE_ROUTES) {
    if (internalCount >= 2) break;
    if (route.pattern.test(sourceContext)) pushInternal({ label: route.label, url: route.url });
  }
  if (internalCount < 2) pushInternal({ label: "Explore More B2B Case Studies", url: "/case-studies" });
  if (internalCount < 2) pushInternal({ label: "Schedule a Technical Consultation", url: "/contact" });

  const externalToAdd: ResourceLink[] = [];
  const pushExternal = (item: ResourceLink | null) => {
    if (!item || !/^https?:\/\//i.test(item.url) || existingUrls.has(item.url)) return;
    existingUrls.add(item.url);
    externalToAdd.push(item);
    externalCount += 1;
  };

  for (const raw of enhancement.external_links ?? []) {
    if (externalCount >= 2) break;
    pushExternal(parseMarkdownOrUrlLink(raw, "Technical Reference Documentation"));
  }
  for (const ref of EXTERNAL_TECH_REFERENCES) {
    if (externalCount >= 2) break;
    if (ref.pattern.test(sourceContext)) pushExternal({ label: ref.label, url: ref.url });
  }
  if (externalCount < 1) {
    pushExternal({
      label: "Google Search Central SEO Starter Guide",
      url: "https://developers.google.com/search/docs/fundamentals/seo-starter-guide",
    });
  }

  return { internalToAdd, externalToAdd };
}

function extractUrls(items: string[]): string[] {
  const matches = items.flatMap((item) => item.match(/https?:\/\/[^\s)<>]+|(?<=[\s(])\/[A-Za-z0-9._~:/?#[\]@!$&'*+,;=-]+/g) ?? []);
  return [...new Set(matches.map((item) => item.replace(/[.,);]+$/, "")))];
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function rubricMetaScore(doc: ParsedDocument): number {
  let score = 0;
  const title = doc.title.trim();
  if (title) {
    score += 15; // presence
    score += 20; // relevance assumed for source/generated title
    if (title.length >= 50 && title.length <= 60) score += 15;
    else if (title.length >= 35 && title.length <= 70) score += 8;
  }
  const desc = doc.meta_description.trim();
  if (desc) {
    score += 15; // presence
    score += 20; // relevance
    if (desc.length >= 140 && desc.length <= 160) score += 15;
    else if (desc.length >= 110 && desc.length <= 180) score += 8;
  }
  return clampScore(score);
}

function rubricLinksScore(doc: ParsedDocument): number {
  const count = doc.links.length;
  if (!count) return doc.filename.toLowerCase().endsWith(".pdf") ? 50 : 0;
  const countPts = count >= 3 ? 40 : 20;
  const hasRelative = doc.links.some((link) => link.startsWith("/") && !link.startsWith("//"));
  const hasAbsolute = doc.links.some((link) => /^https?:\/\//i.test(link));
  const typePts = hasRelative && hasAbsolute ? 30 : (hasRelative || hasAbsolute ? 15 : 0);
  const relevancePts = count >= 3 ? 30 : 20;
  return clampScore(countPts + typePts + relevancePts);
}

function rubricReadabilityScore(baseline: SeoBaseline): number {
  const flesch = baseline.readability;
  const fleschPts = flesch === null ? 20
    : flesch >= 60 ? 40
    : flesch >= 50 ? 35
    : flesch >= 40 ? 25
    : flesch >= 30 ? 15 : 0;
  const sentenceRatio = baseline.signals.sentence_count
    ? baseline.signals.long_sentence_count / baseline.signals.sentence_count
    : 1;
  const sentencePts = baseline.signals.sentence_count === 0 ? 0
    : sentenceRatio === 0 ? 30
    : sentenceRatio <= 0.1 ? 20
    : sentenceRatio <= 0.25 ? 10 : 0;
  const hasMinParagraphs = baseline.signals.paragraph_count >= 3;
  const noLongParagraphs = baseline.signals.long_paragraph_count === 0;
  const paragraphPts = hasMinParagraphs && noLongParagraphs ? 30
    : (hasMinParagraphs || noLongParagraphs ? 15 : 0);
  return clampScore(fleschPts + sentencePts + paragraphPts);
}

function rubricContentQualityScore(doc: ParsedDocument, baseline: SeoBaseline): number {
  const wordPts = doc.word_count >= 300 ? 20
    : doc.word_count >= 200 ? 15
    : doc.word_count >= 100 ? 8 : 0;
  const factsCount = baseline.signals.numeric_facts.length;
  const factsPts = factsCount >= 2 ? 20 : factsCount === 1 ? 10 : 0;
  const lower = doc.text.toLowerCase();
  const hasChallenge = /challenge|problem|issue|bottleneck|pain point/.test(lower);
  const hasApproach = /solution|approach|method|implement|migrated|architecture|built/.test(lower);
  const hasOutcome = /result|impact|outcome|improv|reduc|increas|faster|stable/.test(lower);
  const coveragePts = (hasChallenge ? 20 : 10) + (hasApproach ? 20 : 10) + (hasOutcome ? 20 : 10);
  return clampScore(wordPts + factsPts + coveragePts);
}

function rubricStructureScore(baseline: SeoBaseline): number {
  const h1Pts = baseline.signals.h1_count === 1 ? 40 : 0;
  const headingPts = baseline.signals.heading_count >= 2 ? 30 : 0;
  const hierarchyPts = baseline.signals.heading_hierarchy_valid ? 30 : 0;
  return clampScore(h1Pts + headingPts + hierarchyPts);
}

export function computeScoreProjection(
  originalDoc: ParsedDocument,
  originalBaseline: SeoBaseline,
  optimizedDoc: ParsedDocument,
  optimizedBaseline: SeoBaseline,
  enhancement: Enhancement,
  appliedRewritesCount: number,
  addedFaqsCount: number,
): ScoreProjection {
  const breakdown = enhancement.score_breakdown;

  const origMeta = rubricMetaScore(originalDoc);
  const optMeta = rubricMetaScore(optimizedDoc);
  const metaCurrent = breakdown?.meta_tags.score ?? origMeta;
  const metaProjected = clampScore(Math.max(metaCurrent, metaCurrent + Math.max(0, optMeta - origMeta), optMeta >= 95 ? 100 : optMeta));

  const origLinks = rubricLinksScore(originalDoc);
  const optLinks = rubricLinksScore(optimizedDoc);
  const linksCurrent = breakdown?.links.score ?? origLinks;
  const linksProjected = clampScore(Math.max(linksCurrent, linksCurrent + Math.max(0, optLinks - origLinks)));

  const origRead = rubricReadabilityScore(originalBaseline);
  const optRead = rubricReadabilityScore(optimizedBaseline);
  const readCurrent = breakdown?.readability.score ?? origRead;
  const readBonus = appliedRewritesCount > 0 ? Math.min(8, appliedRewritesCount * 3) : 0;
  const readProjected = clampScore(Math.max(readCurrent, readCurrent + Math.max(0, optRead - origRead) + readBonus));

  const origQuality = rubricContentQualityScore(originalDoc, originalBaseline);
  const optQuality = rubricContentQualityScore(optimizedDoc, optimizedBaseline);
  const qualityCurrent = breakdown?.content_quality.score ?? origQuality;
  const depthBonus = (addedFaqsCount > 0 ? 5 : 0) + (appliedRewritesCount > 0 ? 5 : 0);
  const maxQualityCap = optimizedBaseline.signals.numeric_facts.length >= 2 ? 100
    : optimizedBaseline.signals.numeric_facts.length === 1 ? 90 : 80;
  const qualityProjected = clampScore(Math.min(maxQualityCap, Math.max(qualityCurrent, qualityCurrent + Math.max(0, optQuality - origQuality) + depthBonus)));

  const origStruct = rubricStructureScore(originalBaseline);
  const optStruct = rubricStructureScore(optimizedBaseline);
  const structCurrent = breakdown?.content_structure.score ?? origStruct;
  const structProjected = clampScore(Math.max(structCurrent, structCurrent + Math.max(0, optStruct - origStruct)));

  const categories: CategoryProjection[] = [
    {
      key: "meta_tags",
      label: "Meta Tags",
      current: metaCurrent,
      projected: metaProjected,
      delta: metaProjected - metaCurrent,
      reason: metaProjected > metaCurrent
        ? `Optimized meta title (${optimizedDoc.title.length} chars) and description (${optimizedDoc.meta_description.length} chars) now fit target lengths.`
        : "Meta title and description already meet SEO length and relevance targets.",
    },
    {
      key: "links",
      label: "Links",
      current: linksCurrent,
      projected: linksProjected,
      delta: linksProjected - linksCurrent,
      reason: linksProjected > linksCurrent
        ? `Added verified internal/related links (${optimizedDoc.links.length} total links in the optimized copy).`
        : optimizedDoc.links.length >= 3
          ? `Retained ${optimizedDoc.links.length} verified links in the optimized document.`
          : "Add 2–3 relevant internal page links to boost this category further.",
    },
    {
      key: "readability",
      label: "Readability",
      current: readCurrent,
      projected: readProjected,
      delta: readProjected - readCurrent,
      reason: readProjected > readCurrent
        ? `Improved scannability by splitting dense blocks and long sentences into short paragraphs${appliedRewritesCount ? ` plus ${appliedRewritesCount} clearer rewrite(s)` : ""}.`
        : "Sentence length, Flesch score, and paragraph structure are already strong.",
    },
    {
      key: "content_quality",
      label: "Content Quality",
      current: qualityCurrent,
      projected: qualityProjected,
      delta: qualityProjected - qualityCurrent,
      reason: qualityProjected > qualityCurrent
        ? `Strengthened depth with${addedFaqsCount ? ` ${addedFaqsCount} FAQ(s)` : ""}${addedFaqsCount && appliedRewritesCount ? " and" : ""}${appliedRewritesCount ? ` ${appliedRewritesCount} targeted rewrite(s)` : ""} while keeping all source facts intact.`
        : optimizedBaseline.signals.numeric_facts.length < 2
          ? "We never invent metrics; add 2+ verified numeric outcomes from your project to gain up to +20 pts here."
          : "Source depth and quantified outcomes are preserved.",
    },
    {
      key: "content_structure",
      label: "Content Structure",
      current: structCurrent,
      projected: structProjected,
      delta: structProjected - structCurrent,
      reason: structProjected > structCurrent
        ? "Normalized a single H1 and sequential H2/H3 heading hierarchy."
        : "Heading hierarchy (single H1 and sequential H2/H3 sections) is already optimal.",
    },
  ];

  const overallCurrent = Math.round(categories.reduce((sum, item) => sum + item.current, 0) / categories.length);
  const overallProjected = Math.round(categories.reduce((sum, item) => sum + item.projected, 0) / categories.length);

  const remainingOpportunities: string[] = [];
  if (optimizedBaseline.signals.numeric_facts.length < 2) {
    const needed = 2 - optimizedBaseline.signals.numeric_facts.length;
    remainingOpportunities.push(
      `Add ${needed} more verified numeric metric${needed > 1 ? "s" : ""} (e.g., % CPU reduction, query latency drop, or cost savings) to unlock up to +${needed * 10} pts in Content Quality (+${Math.round((needed * 10) / 5)} overall).`,
    );
  }
  const hasInternal = optimizedDoc.links.some((link) => link.startsWith("/") && !link.startsWith("//"));
  const hasExternal = optimizedDoc.links.some((link) => /^https?:\/\//i.test(link));
  if (!hasInternal && linksProjected < 100) {
    remainingOpportunities.push(
      "Add 1–3 internal links to your own pages (e.g., /services/sql-optimization, /case-studies, or /contact) to earn +15 pts for internal/external link balance (+3 overall).",
    );
  }
  if (!hasExternal && linksProjected < 100) {
    remainingOpportunities.push(
      "Add 1–2 authoritative external links (e.g., official platform docs like learn.microsoft.com, AWS docs, or the client/partner site) to boost external link coverage.",
    );
  }
  if (optimizedDoc.word_count < 300) {
    remainingOpportunities.push(
      `Expand the case study with ${300 - optimizedDoc.word_count}+ more words of verified project context to reach the 300-word benchmark.`,
    );
  }

  return {
    overall_current: overallCurrent,
    overall_projected: overallProjected,
    overall_delta: overallProjected - overallCurrent,
    categories,
    remaining_opportunities: remainingOpportunities,
  };
}

export function buildOptimizedCaseStudy(
  document: ParsedDocument,
  enhancement: Enhancement,
  originalBaseline?: SeoBaseline,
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
  const appliedChanges: string[] = [];
  if (enhancement.meta_title) appliedChanges.push(`Optimized meta title (${enhancement.meta_title.length} chars)`);
  if (enhancement.meta_description) appliedChanges.push(`Optimized meta description (${enhancement.meta_description.length} chars)`);
  if (enhancement.slug) appliedChanges.push(`Set SEO URL slug (/${enhancement.slug})`);
  if (enhancement.h1_suggestion) appliedChanges.push("Aligned single H1 and sequential H2/H3 heading hierarchy");
  if (applied.length) appliedChanges.push(`Applied ${applied.length} fact-checked section rewrite${applied.length > 1 ? "s" : ""}`);

  const lowerBody = markdownBody.toLowerCase();
  const faqs = enhancement.faqs.filter((faq) => {
    const q = faq.question.trim();
    const a = faq.answer.trim();
    return Boolean(q && a && !lowerBody.includes(q.toLowerCase()));
  });
  if (faqs.length) {
    const hasFaqHeading = /^##\s+frequently asked questions\b/im.test(markdownBody);
    const faqHeading = hasFaqHeading ? "## Additional Frequently Asked Questions" : "## Frequently Asked Questions";
    markdownBody += `\n\n${faqHeading}\n\n${faqs.map((faq) => `### ${faq.question.trim()}\n\n${faq.answer.trim()}`).join("\n\n")}`;
    appliedChanges.push(`Added ${faqs.length} GEO-ready FAQ item${faqs.length > 1 ? "s" : ""}`);
  }

  const { internalToAdd, externalToAdd } = buildBalancedResourceLinks(document, enhancement, markdownBody);
  const resourceLinks = [...internalToAdd, ...externalToAdd];
  if (resourceLinks.length) {
    markdownBody += `\n\n## Related Resources\n\n${resourceLinks.map((item) => `- [${item.label}](${item.url})`).join("\n")}`;
    appliedChanges.push(
      `Added ${resourceLinks.length} balanced SEO link${resourceLinks.length > 1 ? "s" : ""} (${internalToAdd.length} internal, ${externalToAdd.length} external)`,
    );
  }

  if (enhancement.cta.trim() && !lowerBody.includes(enhancement.cta.trim().toLowerCase().slice(0, 40))) {
    const hasNextSteps = /^##\s+(?:summary and )?next steps\b/im.test(markdownBody);
    markdownBody += `\n\n${hasNextSteps ? "## Get Started" : "## Next Steps"}\n\n${enhancement.cta.trim()}`;
    appliedChanges.push("Added conversion-focused Call to Action");
  }

  const readabilityPass = optimizeReadabilityMarkdown(markdownBody);
  markdownBody = readabilityPass.markdown;
  if (readabilityPass.improved) {
    appliedChanges.push("Split long sentences and dense paragraphs for faster B2B readability");
  }

  const parsedHeadings = markdownBody.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    return match ? [{ level: `h${match[1].length}`, text: match[2].trim() }] : [];
  });
  const combinedLinks = [
    ...new Set([
      ...document.links,
      ...resourceLinks.map((item) => item.url),
      ...extractUrls([markdownBody]),
    ]),
  ];
  const plainBody = markdownBody
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "");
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

  const baselineBefore = originalBaseline ?? checkSeo(document);
  const baselineAfter = checkSeo(syntheticDocument);
  const scoreProjection = computeScoreProjection(
    document,
    baselineBefore,
    syntheticDocument,
    baselineAfter,
    enhancement,
    applied.length,
    faqs.length,
  );

  const jsonLd = generateJsonLd(syntheticDocument, enhancement);
  appliedChanges.push("Embedded Article & FAQPage JSON-LD structured data");

  const publishMarkdown = [
    "---",
    `title: "${enhancement.meta_title.replace(/"/g, '\\"')}"`,
    `description: "${enhancement.meta_description.replace(/"/g, '\\"')}"`,
    `slug: "${enhancement.slug.replace(/"/g, '\\"')}"`,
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
    applied_changes: appliedChanges,
    score_projection: scoreProjection,
    word_count: syntheticDocument.word_count,
  };
}

type InlineChild = TextRun | ExternalHyperlink;

function parseInlineRuns(text: string): InlineChild[] {
  const children: InlineChild[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      children.push(new TextRun({ text: text.slice(lastIndex, match.index), font: "Calibri", size: 22, color: "1E293B" }));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      children.push(new TextRun({ text: token.slice(2, -2), bold: true, font: "Calibri", size: 22, color: "0F172A" }));
    } else if (match[3]) {
      const label = match[2] || match[3];
      const targetUrl = match[3];
      if (/^https?:\/\//i.test(targetUrl)) {
        children.push(new ExternalHyperlink({
          link: targetUrl,
          children: [new TextRun({ text: label, style: "Hyperlink", font: "Calibri", size: 22, color: "C5442B", underline: {} })],
        }));
      } else {
        children.push(new TextRun({ text: label, bold: true, font: "Calibri", size: 22, color: "C5442B" }));
        children.push(new TextRun({ text: ` (${targetUrl})`, font: "Calibri", size: 20, color: "47505C" }));
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    children.push(new TextRun({ text: text.slice(lastIndex), font: "Calibri", size: 22, color: "1E293B" }));
  }
  if (!children.length) {
    children.push(new TextRun({ text, font: "Calibri", size: 22, color: "1E293B" }));
  }
  return children;
}

function metadataRow(label: string, value: string): TableRow {
  return new TableRow({
    children: [
      new TableCell({
        width: { size: 26, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, fill: "EEF2F6" },
        margins: { top: 80, bottom: 80, left: 140, right: 120 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [new TextRun({ text: label, bold: true, font: "Calibri", size: 20, color: "0F172A" })],
          }),
        ],
      }),
      new TableCell({
        width: { size: 74, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, fill: "F8FAFC" },
        margins: { top: 80, bottom: 80, left: 140, right: 140 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [new TextRun({ text: value || "—", font: "Calibri", size: 20, color: "1E293B" })],
          }),
        ],
      }),
    ],
  });
}

export async function buildOptimizedDocx(
  optimized: { clean_body_markdown?: string; score_projection?: Partial<ScoreProjection> },
  enhancement: Pick<Enhancement, "meta_title" | "meta_description" | "slug">,
): Promise<Buffer> {
  const metaRows: TableRow[] = [
    metadataRow("Meta Title", enhancement.meta_title),
    metadataRow("Meta Description", enhancement.meta_description),
    metadataRow("URL Slug", enhancement.slug ? `/${enhancement.slug.replace(/^\/+/, "")}` : ""),
  ];
  const proj = optimized.score_projection;
  if (typeof proj?.overall_current === "number" && typeof proj?.overall_projected === "number") {
    const deltaText = proj.overall_delta && proj.overall_delta > 0 ? ` (+${proj.overall_delta} pts)` : "";
    metaRows.push(metadataRow("SEO Score Projection", `${proj.overall_current}/100 → ${proj.overall_projected}/100${deltaText}`));
  }

  const metadataTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: "D6DDE6" },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: "D6DDE6" },
      left: { style: BorderStyle.SINGLE, size: 6, color: "D6DDE6" },
      right: { style: BorderStyle.SINGLE, size: 6, color: "D6DDE6" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
    },
    rows: metaRows,
  });

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      spacing: { before: 0, after: 100 },
      children: [new TextRun({ text: "SEO METADATA SUMMARY", bold: true, font: "Calibri", size: 18, color: "D94F35" })],
    }),
    metadataTable,
    new Paragraph({ spacing: { before: 120, after: 120 }, children: [] }),
  ];

  const blocks = (optimized.clean_body_markdown ?? "")
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean);

  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) continue;

    if (lines.length === 1 && lines[0].startsWith("# ")) {
      children.push(new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 200, after: 160 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: "D6DDE6", space: 6 } },
        children: [new TextRun({ text: lines[0].slice(2).trim(), bold: true, font: "Calibri", size: 36, color: "0F172A" })],
      }));
    } else if (lines.length === 1 && lines[0].startsWith("## ")) {
      children.push(new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 280, after: 110 },
        children: [new TextRun({ text: lines[0].slice(3).trim(), bold: true, font: "Calibri", size: 28, color: "0F172A" })],
      }));
    } else if (lines.length === 1 && lines[0].startsWith("### ")) {
      children.push(new Paragraph({
        heading: HeadingLevel.HEADING_3,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: lines[0].slice(4).trim(), bold: true, font: "Calibri", size: 24, color: "334155" })],
      }));
    } else if (lines.length === 1 && lines[0].startsWith("#### ")) {
      children.push(new Paragraph({
        heading: HeadingLevel.HEADING_4,
        spacing: { before: 160, after: 60 },
        children: [new TextRun({ text: lines[0].slice(5).trim(), bold: true, font: "Calibri", size: 22, color: "47505C" })],
      }));
    } else if (lines.every((line) => BULLET_PREFIX_RE.test(line))) {
      for (const line of lines) {
        const cleanItem = line.replace(BULLET_PREFIX_RE, "").trim();
        children.push(new Paragraph({
          bullet: { level: 0 },
          spacing: { before: 40, after: 70, line: 300 },
          children: parseInlineRuns(cleanItem),
        }));
      }
    } else {
      for (const line of lines) {
        if (BULLET_PREFIX_RE.test(line)) {
          children.push(new Paragraph({
            bullet: { level: 0 },
            spacing: { before: 40, after: 70, line: 300 },
            children: parseInlineRuns(line.replace(BULLET_PREFIX_RE, "").trim()),
          }));
        } else {
          children.push(new Paragraph({
            spacing: { before: 40, after: 140, line: 312 },
            children: parseInlineRuns(line),
          }));
        }
      }
    }
  }

  return Packer.toBuffer(new Document({
    title: enhancement.meta_title || "Optimized Case Study",
    description: enhancement.meta_description || "",
    sections: [{
      properties: {
        page: {
          margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
        },
      },
      children,
    }],
  }));
}

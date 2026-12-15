import { basename, extname } from "node:path";
import { candidateFacts } from "./parser.js";
import type { ParsedDocument, SeoBaseline, SeoCheck } from "../types.js";

function sourceTitle(document: ParsedDocument): string {
  if (document.title.trim()) return document.title.trim();
  for (const level of ["h1", "h2"]) {
    const heading = document.headings.find((item) => item.level === level)?.text.trim();
    if (heading) return heading;
  }
  return basename(document.filename, extname(document.filename)).replace(/[-_]+/g, " ").trim() || "B2B Case Study";
}

export function boundedCopy(value: string, minimum: number, maximum: number, filler: string): string {
  let result = value.replace(/\s+/g, " ").trim();
  if (result.length > maximum) {
    const shortened = result.slice(0, maximum).replace(/\s+\S*$/, "").replace(/[ ,:;|-]+$/, "");
    result = shortened.length >= minimum ? shortened : result.slice(0, maximum).trimEnd();
  }
  if (result.length < minimum) {
    const addition = result && !/[.!?]$/.test(result) ? ` ${filler}` : filler;
    result = `${result}${addition}`.slice(0, maximum).trimEnd();
    if (result.length < minimum) result = `${result} Practical B2B Guide`.slice(0, maximum).trimEnd();
  }
  return result;
}

function slugify(value: string): string {
  return value.normalize("NFKD").replace(/[^\x00-\x7F]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "b2b-case-study";
}

export function fallbackSeoElements(document: ParsedDocument, keywords: string[] = []) {
  const title = sourceTitle(document);
  const keyword = keywords.find((item) => item.trim())?.trim() ?? "";
  const titleCore = keyword && !title.toLowerCase().includes(keyword.toLowerCase()) ? keyword : title;
  const metaTitle = boundedCopy(
    `${titleCore} | B2B Case Study: Strategy, Results & Lessons`,
    50, 60, " | B2B Case Study: Strategy and Results",
  );
  const metaDescription = boundedCopy(
    `Explore ${keyword || title} in this case study. Review the documented challenge, approach, and results, then find practical takeaways your B2B team can apply to future projects.`,
    140, 160, " Get practical ideas for your next B2B project.",
  );
  const h1 = boundedCopy(
    keyword && !title.toLowerCase().includes(keyword.toLowerCase()) ? `${keyword}: ${title}` : title,
    1, 120, "",
  );
  const outline = [`H1: ${h1}`];
  for (const item of document.headings) {
    if (/^h[23]$/.test(item.level) && item.text.trim()) outline.push(`${item.level.toUpperCase()}: ${item.text.trim()}`);
    if (outline.length >= 15) break;
  }
  if (outline.length === 1) outline.push(
    "H2: Challenge and objectives (use source-supported details)",
    "H2: Approach and implementation (use source-supported details)",
    "H2: Results and lessons (include verified outcomes only)",
  );
  return {
    meta_title: metaTitle,
    meta_description: metaDescription,
    slug: slugify(title).slice(0, 80).replace(/-+$/, "") || "b2b-case-study",
    h1_suggestion: h1,
    outline,
    cta: "Discuss how these lessons could support your team's goals. Contact our team to explore a B2B solution.",
  };
}

function syllables(word: string): number {
  const normalized = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!normalized) return 0;
  if (normalized.length <= 3) return 1;
  const groups = normalized.match(/[aeiouy]+/g) ?? [];
  let count = groups.length;
  if (normalized.endsWith("e")) count -= 1;
  if (normalized.endsWith("le") && normalized.length > 2 && !/[aeiouy]le$/.test(normalized)) count += 1;
  return Math.max(1, count);
}

function sentences(text: string): string[] {
  return text.split(/\n+/).flatMap((block) => block.trim().split(/(?<=[.!?])\s+/)).map((item) => item.trim()).filter(Boolean);
}

function flesch(text: string, words: number): number | null {
  if (words < 30) return null;
  const punctuationSentences = (text.match(/[.!?]+(?:\s|$)/g) ?? []).length;
  const lineSplitSentences = sentences(text).length;
  const sentenceCount = Math.max(1, punctuationSentences, lineSplitSentences);
  const wordList = text.match(/\b[\w'-]+\b/g) ?? [];
  const syllableCount = wordList.reduce((total, word) => total + syllables(word), 0);
  return 206.835 - 1.015 * (words / sentenceCount) - 84.6 * (syllableCount / Math.max(1, words));
}

function check(
  item: string, category: string, status: SeoCheck["status"], location: string,
  current: string, action: string, replacement: string,
): SeoCheck {
  return { item, category, status, location, current, action, replacement, detail: current };
}

function rewriteSentence(sentence: string): string {
  const clauses = sentence.split(/(?<=[,;:])\s+/);
  if (clauses.length < 2) return "";
  if (clauses.join(" ").toLowerCase().replace(/\s+/g, " ") !== sentence.toLowerCase().replace(/\s+/g, " ")) return "";
  return clauses.join("\n");
}

export function checkSeo(
  document: ParsedDocument,
  lockedFacts: string[] = [],
  allowTextRewrites = false,
): SeoBaseline {
  const { text, title, meta_description: description, headings, links, word_count: wordCount } = document;
  const assets = fallbackSeoElements(document);
  const headingItems = headings.filter((item) => /^h[1-6]$/.test(item.level));
  const h1Items = headingItems.filter((item) => item.level === "h1");
  const levels = headingItems.map((item) => Number(item.level.slice(1)));
  const hierarchyValid = Boolean(levels.length && levels[0] === 1)
    && levels.slice(1).every((level, index) => level <= levels[index] + 1);
  const paragraphs = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const sentenceList = sentences(text);
  const sentenceItems = sentenceList.map((sentence, index) => ({ sentence, index: index + 1 }))
    .filter(({ sentence }) => (sentence.match(/\b[\w'-]+\b/g) ?? []).length > 25);
  const longParagraphs = paragraphs.map((paragraph, index) => ({ paragraph, index: index + 1 }))
    .filter(({ paragraph }) => paragraph.split(/\s+/).length > 120);
  const numericFacts = candidateFacts(text);
  const readability = flesch(text, wordCount);
  const readabilityGood = readability !== null && readability >= 50 && sentenceItems.length === 0;
  const paragraphGood = paragraphs.length >= 3 && longParagraphs.length === 0;

  const checks: SeoCheck[] = [];
  checks.push(check(
    "Content length (at least 300 words)", "Content", wordCount >= 300 ? "pass" : "warn",
    "Body", `Document contains ${wordCount} words.`,
    wordCount >= 300 ? "Keep the body length." : "Expand the case study with source-supported detail.",
    wordCount >= 300 ? "No replacement required." : "## Results and key takeaways\nSummarize only the verified results, timeframe, and lessons already present in this case study.",
  ));
  checks.push(check(
    "Quantified outcomes & proof metrics (2+ figures)", "Content", numericFacts.length >= 2 ? "pass" : "warn",
    "Results / Body", numericFacts.length ? `Detected ${numericFacts.length} numeric metrics (${numericFacts.slice(0, 5).join(", ")}).` : "No quantified metrics, percentages, or benchmarks detected.",
    numericFacts.length >= 2 ? "Keep concrete metrics visible in headings and results." : "Highlight verified metrics from the project.",
    numericFacts.length >= 2 ? "No replacement required." : "## Key Results\n- **[Verified Metric 1]:** Before vs. after impact\n- **[Verified Metric 2]:** Time or cost saved",
  ));
  const lowerText = text.toLowerCase();
  const hasChallenge = /\b(challenges?|problems?|issues?|bottlenecks?|pain points?|slow|spikes?|delays?|legacy)\b/.test(lowerText);
  const hasApproach = /\b(solutions?|approach(?:es)?|methods?|implement\w*|migrated|architecture|built|rewrote|tuned|optimized|debugged)\b/.test(lowerText);
  const hasOutcome = /\b(results?|impacts?|outcomes?|improv\w*|reduc\w*|increas\w*|faster|stable|reliable|saved|efficiency|dropped|cut|grew|achieved|delivered)\b/.test(lowerText);
  const missingPillars = [
    !hasChallenge ? "Challenge" : "",
    !hasApproach ? "Approach" : "",
    !hasOutcome ? "Outcome" : "",
  ].filter(Boolean);
  checks.push(check(
    "Case study narrative (Challenge, Approach & Outcomes)", "Content",
    missingPillars.length === 0 ? "pass" : "warn",
    "Body",
    missingPillars.length === 0
      ? "Detected evidence for Challenge, Approach, and Outcomes."
      : `Missing or weak narrative sections: ${missingPillars.join(", ")}.`,
    missingPillars.length === 0
      ? "Keep the problem → approach → verified outcome story arc clear."
      : `Strengthen the ${missingPillars.join(" and ")} section(s) with specific, source-backed project details.`,
    missingPillars.length === 0
      ? "No replacement required."
      : "## The Challenge\nDescribe the bottleneck or business need.\n\n## Our Approach\nExplain the technical architecture and changes made.\n\n## Verified Results\nState concrete operational or measurable outcomes.",
  ));
  checks.push(check(
    "Single descriptive H1", "Structure", h1Items.length === 1 ? "pass" : h1Items.length > 1 ? "fail" : "warn",
    "H1", h1Items.map((item) => item.text).join("; ") || "No H1 element found.",
    h1Items.length === 1 ? "Keep one H1." : "Use one H1 for the page's main subject.",
    h1Items.length === 1 ? "No replacement required." : `# ${assets.h1_suggestion}`,
  ));
  checks.push(check(
    "Meta title (50-60 characters)", "Metadata", title.length >= 50 && title.length <= 60 ? "pass" : "warn",
    "Title", title ? `${title} (${title.length} chars)` : "No <title> element found.",
    title.length >= 50 && title.length <= 60 ? "Keep the current title." : "Set a concise 50-60 character title in page metadata.",
    title.length >= 50 && title.length <= 60 ? "No replacement required." : `<title>${assets.meta_title}</title>`,
  ));
  checks.push(check(
    "Meta description (140-160 characters)", "Metadata", description.length >= 140 && description.length <= 160 ? "pass" : "warn",
    "Meta description", description ? `${description} (${description.length} chars)` : "No meta description found.",
    description.length >= 140 && description.length <= 160 ? "Keep the current description." : "Set a concise 140-160 character summary in page metadata.",
    description.length >= 140 && description.length <= 160 ? "No replacement required." : `<meta name="description" content="${assets.meta_description}">`,
  ));
  checks.push(check(
    "Descriptive headings", "Structure", headingItems.length >= 2 ? "pass" : "warn",
    "Body headings", headingItems.slice(0, 5).map((item) => item.text).join("; ") || "No H1-H6 headings found.",
    headingItems.length >= 2 ? "Keep descriptive headings." : "Add section headings that describe source-supported content.",
    headingItems.length >= 2 ? "No replacement required." : "## Challenge and objectives\n## Approach and implementation\n## Results and lessons",
  ));

  const hierarchyLocation = !levels.length ? "Body headings" : "Heading structure";
  checks.push(check(
    "Heading hierarchy", "Structure", hierarchyValid ? "pass" : levels.length ? "fail" : "warn",
    hierarchyLocation, !levels.length ? "No heading hierarchy found." : hierarchyValid ? "Heading levels are sequential." : `Heading levels: ${levels.join(" → ")}`,
    hierarchyValid ? "Keep the sequential heading levels." : "Use one H1 and do not skip heading levels.",
    hierarchyValid ? "No replacement required." : `# ${assets.h1_suggestion}`,
  ));
  const internalLinks = links.filter((link) => link.startsWith("/") && !link.startsWith("//"));
  const externalLinks = links.filter((link) => /^https?:\/\//i.test(link));
  const linksBalanced = links.length >= 3 && internalLinks.length >= 1 && externalLinks.length >= 1;
  const linkAction = !links.length
    ? "Add 3+ relevant links mixing internal pages (service, related case study, contact) and authoritative external docs."
    : links.length < 3
      ? `Found ${links.length} link(s); add ${3 - links.length} more relevant link(s) and include both internal and external links.`
      : !internalLinks.length
        ? "Add 1–3 internal links to your own service, capability, case study, or contact pages for full Links points."
        : !externalLinks.length
          ? "Add 1–2 authoritative external links (official platform docs, vendor site, or industry standards) for full Links points."
          : "Keep this strong mix of internal and external links.";
  const linkExamples = [
    "Internal links (your own site):",
    "- [SQL Server Optimization Services](/services/sql-server-optimization)",
    "- [More Construction Tech Case Studies](/case-studies)",
    "- [Schedule a Technical Consultation](/contact)",
    "",
    "External links (authoritative references):",
    "- [Microsoft SQL Execution Plan Reference](https://learn.microsoft.com/en-us/sql/relational-databases/performance/execution-plans)",
    "- [Client / Platform Website](https://example-client.com)",
  ].join("\n");
  checks.push(check(
    "Internal and external links (3+ links; both types)", "Links",
    linksBalanced ? "pass" : "warn",
    "Links in body copy",
    links.length
      ? `${links.length} link(s) found (${internalLinks.length} internal, ${externalLinks.length} external): ${links.slice(0, 5).join(", ")}`
      : "No links found.",
    linkAction,
    linksBalanced ? "No replacement required." : linkExamples,
  ));
  const rewriteExamples = allowTextRewrites ? sentenceItems.slice(0, 3).flatMap(({ sentence, index }) => {
    const after = rewriteSentence(sentence);
    return after ? [{ location: `Body sentence #${index}`, before: sentence, after }] : [];
  }) : [];
  const readabilityCurrent = readability === null
    ? "Not enough text to calculate a reliable Flesch score."
    : `Flesch reading ease: ${readability.toFixed(1)} (B2B target: 50+).`;
  checks.push(check(
    "Readable copy (Flesch 50+; sentences <=25 words)", "Readability",
    readabilityGood ? "pass" : "warn", rewriteExamples[0]?.location ?? "Body copy",
    `${readabilityCurrent} ${sentenceItems.slice(0, 3).map(({ sentence, index }) => `Body sentence #${index} (${sentence.split(/\s+/).length} words): ${sentence}`).join("; ")}`,
    readabilityGood ? "Keep the current reading level." : "Split long sentences at clause boundaries.",
    rewriteExamples.length ? rewriteExamples.map(({ before, after }) => `Before: ${before}\nAfter:\n${after}`).join("\n\n")
      : readabilityGood ? "No replacement required." : "Shorten sentences to 25 words or fewer while keeping all names, metrics, and outcomes unchanged.",
  ));
  checks.push(check(
    "Paragraph structure (3+ paragraphs; <=120 words each)", "Readability", paragraphGood ? "pass" : "warn",
    longParagraphs.length ? `Body paragraph #${longParagraphs[0].index}` : "Body",
    longParagraphs.length
      ? `${paragraphs.length} paragraphs; ${longParagraphs.slice(0, 2).map(({ paragraph, index }) => `Paragraph #${index} (${paragraph.split(/\s+/).length} words): ${paragraph}`).join("; ")}`
      : `${paragraphs.length} paragraphs.`,
    paragraphGood ? "Keep the current paragraph breaks." : "Break up dense paragraphs without changing the source wording.",
    paragraphGood ? "No replacement required." : "Add paragraph breaks after complete sentences.",
  ));

  return {
    checks,
    word_count: wordCount,
    readability,
    signals: {
      numeric_facts: numericFacts,
      h1_count: h1Items.length,
      heading_count: headingItems.length,
      heading_hierarchy_valid: hierarchyValid,
      sentence_count: sentenceList.length,
      long_sentence_count: sentenceItems.length,
      paragraph_count: paragraphs.length,
      long_paragraph_count: longParagraphs.length,
    },
    sentence_rewrites: rewriteExamples,
  };
}

export function computeRubricFacts(document: ParsedDocument, baseline: SeoBaseline) {
  const titleLen = document.title.trim().length;
  const descLen = document.meta_description.trim().length;
  const titlePresencePts = titleLen > 0 ? 15 : 0;
  const titleLengthPts = titleLen >= 50 && titleLen <= 60 ? 15 : (titleLen >= 35 && titleLen <= 70 ? 8 : 0);
  const descPresencePts = descLen > 0 ? 15 : 0;
  const descLengthPts = descLen >= 140 && descLen <= 160 ? 15 : (descLen >= 110 && descLen <= 180 ? 8 : 0);
  const metaDeterministicPts = titlePresencePts + titleLengthPts + descPresencePts + descLengthPts;

  const isPdf = document.filename.toLowerCase().endsWith(".pdf");
  const internalCount = document.links.filter((link) => link.startsWith("/") && !link.startsWith("//")).length;
  const externalCount = document.links.filter((link) => /^https?:\/\//i.test(link)).length;
  const linkCountPts = document.links.length >= 3 ? 40 : document.links.length >= 1 ? 20 : 0;
  const linkTypePts = internalCount > 0 && externalCount > 0 ? 30 : (internalCount > 0 || externalCount > 0 ? 15 : 0);
  const linksNeutralPdf = isPdf && document.links.length === 0;
  const linksDeterministicPts = linksNeutralPdf ? 50 : linkCountPts + linkTypePts;

  const fleschScore = baseline.readability;
  const fleschPts = fleschScore === null ? 20
    : fleschScore >= 60 ? 40
    : fleschScore >= 50 ? 35
    : fleschScore >= 40 ? 25
    : fleschScore >= 30 ? 15 : 0;
  const longSentenceRatio = baseline.signals.sentence_count
    ? baseline.signals.long_sentence_count / baseline.signals.sentence_count
    : 1;
  const sentencePts = baseline.signals.sentence_count === 0 ? 0
    : longSentenceRatio === 0 ? 30
    : longSentenceRatio <= 0.1 ? 20
    : longSentenceRatio <= 0.25 ? 10 : 0;
  const minParagraphs = baseline.signals.paragraph_count >= 3;
  const noLongParagraphs = baseline.signals.long_paragraph_count === 0;
  const paragraphPts = minParagraphs && noLongParagraphs ? 30
    : (minParagraphs || noLongParagraphs ? 15 : 0);
  const exactReadabilityScore = Math.max(0, Math.min(100, fleschPts + sentencePts + paragraphPts));

  const wordCountPts = document.word_count >= 300 ? 20
    : document.word_count >= 200 ? 15
    : document.word_count >= 100 ? 8 : 0;
  const numericFactsPts = baseline.signals.numeric_facts.length >= 2 ? 20
    : baseline.signals.numeric_facts.length === 1 ? 10 : 0;
  const contentDeterministicPts = wordCountPts + numericFactsPts;

  const h1Pts = baseline.signals.h1_count === 1 ? 40 : 0;
  const headingCountPts = baseline.signals.heading_count >= 2 ? 30 : 0;
  const hierarchyPts = baseline.signals.heading_hierarchy_valid ? 30 : 0;
  const exactStructureScore = Math.max(0, Math.min(100, h1Pts + headingCountPts + hierarchyPts));

  return {
    meta: {
      title_length: titleLen,
      title_in_50_60: titleLen >= 50 && titleLen <= 60,
      description_length: descLen,
      description_in_140_160: descLen >= 140 && descLen <= 160,
      deterministic_points: metaDeterministicPts,
      max_score: metaDeterministicPts + (titleLen > 0 ? 20 : 0) + (descLen > 0 ? 20 : 0),
    },
    links: {
      total_count: document.links.length,
      internal_count: internalCount,
      external_count: externalCount,
      neutral_pdf_without_links: linksNeutralPdf,
      deterministic_points: linksDeterministicPts,
      max_score: linksNeutralPdf ? 50 : (document.links.length ? linksDeterministicPts + 30 : 0),
    },
    readability: {
      flesch_points: fleschPts,
      long_sentence_ratio_pct: Math.round(longSentenceRatio * 1000) / 10,
      sentence_points: sentencePts,
      paragraph_points: paragraphPts,
      exact_score: exactReadabilityScore,
    },
    content_quality: {
      word_count_points: wordCountPts,
      numeric_facts_points: numericFactsPts,
      deterministic_points: contentDeterministicPts,
      max_score: contentDeterministicPts + 60,
    },
    content_structure: {
      h1_points: h1Pts,
      heading_count_points: headingCountPts,
      hierarchy_points: hierarchyPts,
      exact_score: exactStructureScore,
    },
  };
}

export function generateJsonLd(document: ParsedDocument, enhancement: Partial<ReturnType<typeof fallbackSeoElements>> & { faqs?: Array<{ question: string; answer: string }> }): string {
  const graph: Array<Record<string, unknown>> = [{
    "@type": "Article",
    headline: (enhancement.h1_suggestion || enhancement.meta_title || sourceTitle(document)).slice(0, 110),
    description: enhancement.meta_description || document.meta_description || "",
    wordCount: document.word_count,
    articleSection: "Case Study",
  }];
  const faqs = (enhancement.faqs ?? []).filter((item) => item.question && item.answer);
  if (faqs.length) graph.push({
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.question.trim(),
      acceptedAnswer: { "@type": "Answer", text: item.answer.trim() },
    })),
  });
  return `<script type="application/ld+json">\n${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2)}\n</script>`;
}

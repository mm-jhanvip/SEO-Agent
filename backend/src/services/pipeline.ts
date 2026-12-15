import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type {
  Analysis, Enhancement, ModelScoreBreakdown, ParsedDocument, ResearchResult, SeoBaseline, TokenUsage,
} from "../types.js";
import { buildOptimizedCaseStudy } from "./assembler.js";
import { buildCaseStudyPageMarkdown, buildCaseStudyPagePreview, emptyPageContent, pageTemplateForPrompt, TECH_LOGO_NAMES } from "./caseStudyPage.js";
import { LlmCallBudget } from "./callBudget.js";
import { callStructured } from "./llm.js";
import { candidateFacts, parseDocument, sliceForLlm } from "./parser.js";
import { ANALYZE_SYSTEM, ENHANCE_SYSTEM, SEO_SCORE_RUBRIC } from "../prompts.js";
import { research, sitemapSuggestions } from "./research.js";
import { boundedCopy, checkSeo, computeRubricFacts, fallbackSeoElements } from "./scorer.js";

type Usage = TokenUsage;
type AnalyzeOptions = { generateCaseStudyPage: boolean };

function mergeUsage(left: Usage, right: Usage): Usage {
  return {
    input_tokens: left.input_tokens + right.input_tokens,
    output_tokens: left.output_tokens + right.output_tokens,
    total_tokens: left.total_tokens + right.total_tokens,
  };
}

function emptyUsage(): Usage {
  return { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
}

export function overallModelScore(scoreBreakdown: ModelScoreBreakdown): number {
  const categoryScores = Object.values(scoreBreakdown).map(({ score }) => score);
  return Math.round(categoryScores.reduce((total, score) => total + score, 0) / categoryScores.length);
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function calibrateScoreBreakdown(
  breakdown: ModelScoreBreakdown,
  facts: ReturnType<typeof computeRubricFacts>,
): ModelScoreBreakdown {
  return {
    meta_tags: {
      ...breakdown.meta_tags,
      score: clampInt(breakdown.meta_tags.score, facts.meta.deterministic_points, facts.meta.max_score),
    },
    links: {
      ...breakdown.links,
      score: facts.links.neutral_pdf_without_links
        ? 50
        : clampInt(breakdown.links.score, facts.links.deterministic_points, facts.links.max_score),
    },
    readability: {
      ...breakdown.readability,
      score: facts.readability.exact_score,
    },
    content_quality: {
      ...breakdown.content_quality,
      score: clampInt(breakdown.content_quality.score, facts.content_quality.deterministic_points, facts.content_quality.max_score),
    },
    content_structure: {
      ...breakdown.content_structure,
      score: facts.content_structure.exact_score,
    },
  };
}

function readSitemap(): string[] {
  try {
    return readFileSync(join(process.cwd(), "data", "sitemap_urls.txt"), "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .filter((line) => {
        try {
          return ["http:", "https:"].includes(new URL(line).protocol);
        } catch {
          return false;
        }
      });
  } catch {
    return [];
  }
}

function competitorHeadingLists(result: ResearchResult) {
  return result.competitors.slice(0, 3).map((competitor) =>
    competitor.headings.filter((heading) => ["h1", "h2", "h3"].includes(heading.level)).slice(0, 15));
}

function normalize(value: string): string {
  return value.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

function validateOverviewAnswers(analysis: Analysis, source: string): void {
  const geo = analysis.ai_overview_keywords;
  const checks = new Map(geo.alignment_checks.map((item) => [normalize(item.query), item]));
  const snippets: string[] = [];
  const results: Array<Record<string, unknown>> = [];
  for (const [index, query] of geo.ai_overview_queries.entries()) {
    const snippet = geo.direct_answer_snippets[index]?.trim() ?? "";
    const check = checks.get(normalize(query));
    const evidence = check?.source_evidence.trim() ?? "";
    const evidenceFound = Boolean(evidence) && normalize(source).includes(normalize(evidence));
    const wordCount = snippet.split(/\s+/).filter(Boolean).length;
    const issues: string[] = [];
    if (!check) issues.push("The model did not return an alignment check for this query.");
    if (!check?.query_relevant) issues.push("Query relevance was not confirmed.");
    if (!check?.answer_supported) issues.push("Support for all answer claims was not confirmed.");
    if (!evidenceFound) issues.push("Quoted source evidence could not be verified in the document.");
    if (wordCount < 35 || wordCount > 70) issues.push(`The answer (${wordCount} words) is outside the 35-70 word snippet target.`);
    const verified = Boolean(check?.query_relevant && check.answer_supported && evidenceFound && wordCount >= 35 && wordCount <= 70);
    snippets.push(verified ? snippet : "");
    results.push({
      query,
      verified,
      query_relevant: check?.query_relevant ?? false,
      answer_supported: check?.answer_supported ?? false,
      source_evidence: evidence,
      evidence_found: evidenceFound,
      word_count: wordCount,
      concern: check?.concern ?? "",
      issues,
    });
  }
  geo.direct_answer_snippets = snippets;
  geo.alignment_results = results;
}

function isFactPreserved(fact: string, text: string): boolean {
  const escaped = fact.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<!\\w)${escaped}(?!\\w)`).test(text);
}

export function filterSafeRewrites(rewrites: Enhancement["rewritten_sections"], facts: string[]) {
  const safe: Enhancement["rewritten_sections"] = [];
  const warnings: string[] = [];
  for (const rewrite of rewrites) {
    const label = rewrite.location || rewrite.section || "Section";
    if (!rewrite.text.trim()) continue;
    if (!rewrite.before.trim()) {
      warnings.push(`Withheld rewrite for "${label}" because the original excerpt was omitted.`);
      continue;
    }
    const required = facts.filter((fact) => fact && isFactPreserved(fact, rewrite.before));
    const dropped = required.filter((fact) => !isFactPreserved(fact, rewrite.text));
    if (dropped.length) {
      warnings.push(`Withheld rewrite for "${label}" because it changed locked facts: ${dropped.join(", ")}.`);
    } else {
      safe.push(rewrite);
    }
  }
  return { safe, warnings };
}

function fallbackEnhancement(
  document: ParsedDocument,
  analysis: Analysis,
  baseline: SeoBaseline,
  researchResult: ResearchResult,
  error: string,
): Enhancement {
  const keywords = [...analysis.primary_keywords, ...analysis.secondary_keywords, ...researchResult.suggestions];
  const assets = fallbackSeoElements(document, keywords);
  const topic = assets.h1_suggestion;
  return {
    ...assets,
    faqs: [
      { question: `What can B2B teams learn from ${topic}?`, answer: "Review the challenge, approach, and verified outcomes described in the source case study." },
      { question: "Which results are documented?", answer: "Use only metrics and outcomes explicitly stated in the source case study; verify them before publishing." },
    ],
    image_alt_text: document.headings.slice(0, 3).map((heading) => `Image illustrating ${heading.text}`),
    internal_links: [],
    external_links: [],
    rewritten_sections: [],
    case_study_page: emptyPageContent(),
    gap_analysis: baseline.checks.filter((item) => item.status !== "pass").map((item) => `${item.location}: ${item.action}`),
    ...(error ? { fallback_reason: error } : {}),
  };
}

function fillMissingRecommendations(result: Enhancement, fallback: Enhancement): Enhancement {
  if (!result.meta_title.trim()) result.meta_title = fallback.meta_title;
  if (!result.meta_description.trim()) result.meta_description = fallback.meta_description;
  if (!result.slug.trim()) result.slug = fallback.slug;
  if (!result.h1_suggestion.trim()) result.h1_suggestion = fallback.h1_suggestion;
  if (!result.outline.length) result.outline = fallback.outline;
  if (!result.faqs.length) result.faqs = fallback.faqs;
  if (!result.image_alt_text.length) result.image_alt_text = fallback.image_alt_text;
  if (!result.internal_links.length) result.internal_links = fallback.internal_links;
  if (!result.external_links.length) result.external_links = fallback.external_links;
  if (!result.cta.trim()) result.cta = fallback.cta;
  if (result.meta_title.length < 50 || result.meta_title.length > 60) {
    result.meta_title = boundedCopy(result.meta_title, 50, 60, " | B2B Case Study");
  }
  if (result.meta_description.length < 140 || result.meta_description.length > 160) {
    result.meta_description = boundedCopy(result.meta_description, 140, 160, " Explore key lessons and verified results.");
  }
  result.gap_analysis = [...new Set([...result.gap_analysis, ...fallback.gap_analysis])];
  return result;
}

function baseAnalysis(document: ParsedDocument, baseline: SeoBaseline): Analysis {
  return {
    locked_facts: candidateFacts(document.text),
    intent: "",
    primary_keywords: [],
    secondary_keywords: [],
    long_tail_keywords: [],
    failed_items: baseline.checks.filter((item) => item.status === "fail").map((item) => item.item),
    warned_items: baseline.checks.filter((item) => item.status === "warn").map((item) => item.item),
    ai_overview_keywords: { title_core_terms: [], ai_overview_queries: [], direct_answer_snippets: [], alignment_checks: [] },
    readability_review: { summary: "", strengths: [], improvements: [] },
  };
}

export async function analyzeCaseStudy(filename: string, fileData: Buffer, options: AnalyzeOptions) {
  const document = await parseDocument(filename, fileData);
  let baseline = checkSeo(document);
  const sitemapUrls = readSitemap();
  const researchResult = await research(document, sitemapUrls);
  const warnings = [...researchResult.warnings];
  let analysis = baseAnalysis(document, baseline);
  let enhancement: Enhancement;
  let tokenUsage = emptyUsage();
  const callBudget = new LlmCallBudget();
  let recommendationMode = "Rule-Based Fallback";
  let analysisAvailable = false;
  let analysisError = "";
  let enhancementError = "";

  const call = async <T>(name: "analysis" | "enhancement", prompt: string, payload: Record<string, unknown>) => {
    const result = await callBudget.invoke(() => callStructured<T>(name, prompt, payload));
    tokenUsage = mergeUsage(tokenUsage, result.usage);
    return result.result;
  };

  try {
    const slices = sliceForLlm(document, candidateFacts(document.text));
    const analysisPayload = {
      ...slices,
      title_signals: {
        title: researchResult.title || document.title,
        core_terms: researchResult.title_terms.title_core_terms.slice(0, 12),
        topic: researchResult.title_terms.core_topic,
        technology_service: researchResult.title_terms.technology_service,
        outcome: researchResult.title_terms.outcome,
        trigger_queries: researchResult.title_trigger_queries.slice(0, 8),
        autocomplete_suggestions: researchResult.suggestions.slice(0, 8),
      },
      checklist: baseline.checks.filter((item) => item.status === "fail" || item.status === "warn")
        .map(({ item, status }) => ({ item, status })),
      readability_signals: {
        flesch_reading_ease: baseline.readability,
        word_count: document.word_count,
        checks: baseline.checks.filter((item) => item.category === "Readability")
          .slice(0, 3).map((item) => ({ item: item.item, status: item.status, detail: item.current.slice(0, 350) })),
      },
      competitors: competitorHeadingLists(researchResult),
    };
    analysis = await call<Analysis>("analysis", ANALYZE_SYSTEM, analysisPayload);
    analysis.locked_facts = [...new Set([
      ...candidateFacts(document.text),
      ...analysis.locked_facts.filter(Boolean),
    ])].slice(0, 100);
    analysis.secondary_keywords = [...new Set([...analysis.secondary_keywords, ...researchResult.suggestions])].slice(0, 20);
    validateOverviewAnswers(analysis, document.text);
    analysisAvailable = true;
    baseline = checkSeo(document, analysis.locked_facts, true);
  } catch (error) {
    analysisError = error instanceof Error ? error.message : "The analysis model request failed.";
    warnings.push(`LLM analysis failed: ${analysisError}`);
    analysis = baseAnalysis(document, baseline);
  }

  if (!analysisAvailable) {
    enhancement = fallbackEnhancement(document, analysis, baseline, researchResult, analysisError);
  } else {
    const sitemapCandidates = sitemapSuggestions(analysis, sitemapUrls, 8);
    const rubricFacts = computeRubricFacts(document, baseline);
    const enhancementPayload: Record<string, unknown> = {
      ...sliceForLlm(document, analysis.locked_facts),
      intent: analysis.intent,
      keywords: {
        primary: analysis.primary_keywords.slice(0, 5),
        secondary: analysis.secondary_keywords.slice(0, 8),
        long_tail: analysis.long_tail_keywords.slice(0, 8),
      },
      issues: { failed: analysis.failed_items.slice(0, 10), warned: analysis.warned_items.slice(0, 10) },
      seo_score_evidence: {
        source_text_coverage: "Bounded intro, tail, selected metric excerpts, and extracted SEO signals; not the complete source text.",
        source_format: extname(document.filename).slice(1).toLowerCase(),
        source_metadata: {
          title: document.title,
          title_length: document.title.length,
          meta_description: document.meta_description,
          meta_description_length: document.meta_description.length,
          url_slug: document.url_slug,
        },
        word_count: document.word_count,
        extracted_links: document.links,
        link_signals: {
          count: document.links.length,
          root_relative_count: document.links.filter((link) => link.startsWith("/") && !link.startsWith("//")).length,
          absolute_http_count: document.links.filter((link) => /^https?:\/\//i.test(link)).length,
        },
        numeric_fact_count: baseline.signals.numeric_facts.length,
        headings: document.headings,
        readability_score: baseline.readability,
        signals: baseline.signals,
        rubric_facts: rubricFacts,
        locked_facts: analysis.locked_facts,
        checks: baseline.checks.map(({ item, category, status, location, current, action }) => ({
          item, category, status, location, current, action,
        })),
      },
      seo_score_rubric: SEO_SCORE_RUBRIC,
      available_internal_urls: sitemapCandidates,
      competitors: competitorHeadingLists(researchResult),
      case_study_page_requirements: options.generateCaseStudyPage
        ? "Populate only source-backed template fields. For every populated field/item quote exact source_evidence from the provided slices. Leave unsupported fields empty. Do not invent a hero image or route. For technologies prefer an exact supplied logo-key name when supported."
        : "Static page generation was not requested. Leave all case_study_page fields empty.",
    };
    if (options.generateCaseStudyPage) {
      enhancementPayload.case_study_page_template = pageTemplateForPrompt();
      enhancementPayload.website_tech_logo_names = [...TECH_LOGO_NAMES].sort();
    }
    try {
      const generated = await call<Enhancement>("enhancement", ENHANCE_SYSTEM, enhancementPayload);
      if (!generated.score_breakdown) throw new Error("The model did not return all five SEO category scores.");
      const calibratedBreakdown = calibrateScoreBreakdown(generated.score_breakdown, rubricFacts);
      enhancement = fillMissingRecommendations({
        ...generated,
        score_breakdown: calibratedBreakdown,
        score: overallModelScore(calibratedBreakdown),
      }, fallbackEnhancement(document, analysis, baseline, researchResult, ""));
      const filtered = filterSafeRewrites(enhancement.rewritten_sections, analysis.locked_facts);
      enhancement.rewritten_sections = filtered.safe;
      warnings.push(...filtered.warnings);
      enhancement.internal_links = sitemapUrls.length
        ? enhancement.internal_links.filter((link) => sitemapUrls.some((url) => link.includes(url)))
        : [];
      if (!enhancement.internal_links.length) enhancement.internal_links = sitemapCandidates.slice(0, 5);
      recommendationMode = (process.env.LLM_PROVIDER || "gemini").toLowerCase() === "ollama" ? "Ollama LLM" : "Gemini LLM";
    } catch (error) {
      enhancementError = error instanceof Error ? error.message : "The enhancement model request failed.";
      warnings.push(`LLM enhancement failed: ${enhancementError}`);
      enhancement = fallbackEnhancement(document, analysis, baseline, researchResult, enhancementError);
    }
  }

  if (!options.generateCaseStudyPage) enhancement.case_study_page = emptyPageContent();
  const optimized = buildOptimizedCaseStudy(document, enhancement, baseline);
  const caseStudyPageMarkdown = options.generateCaseStudyPage
    ? buildCaseStudyPageMarkdown(document, enhancement)
    : "";
  const caseStudyPagePreview = options.generateCaseStudyPage
    ? buildCaseStudyPagePreview(document, enhancement, optimized.clean_body_markdown)
    : null;
  return {
    document,
    baseline,
    analysis,
    research: researchResult,
    enhancement,
    optimized_case_study: optimized,
    case_study_page_markdown: caseStudyPageMarkdown,
    case_study_page_preview: caseStudyPagePreview,
    warnings: [...new Set(warnings)],
    errors: [],
    llm_calls: Math.min(callBudget.calls, 2),
    token_usage: tokenUsage,
    recommendation_mode: recommendationMode,
    ...(analysisError ? { llm_error: analysisError } : {}),
    ...(enhancementError ? { enhancement_error: enhancementError } : {}),
  };
}

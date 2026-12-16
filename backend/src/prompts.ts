export const ANALYZE_SYSTEM = `Analyze only the supplied title signals, bounded source slices, checklist and competitor headings. Extract source facts, intent, keywords and failed/warned checks. Include every client name, technology and numeric fact needed to protect rewrites. For AI Overview, return 6-8 relevant queries, concise direct answers and one alignment check per query with verbatim source evidence. Do not invent results or claims. Return only the requested JSON.`;

export const SEO_SCORE_RUBRIC = {
  version: "seo-score-v1",
  overall: "The backend calculates the overall score by rounding the arithmetic mean of the five integer category scores.",
  scoring_rule: "Award full criterion points when met, half points for partial evidence, and zero otherwise, except where a tier is explicitly defined. Round each category total to the nearest integer.",
  non_scoring_signals: {
    url_slug: "Use a supplied slug as context only; do not penalize an absent slug because the original page URL may not be available.",
  },
  categories: {
    meta_tags: {
      title: { presence: 15, length_50_to_60: 15, relevance_to_source: 20 },
      description: { presence: 15, length_140_to_160: 15, relevance_to_source: 20 },
    },
    links: {
      extracted_link_count: "0 links = 0 points; 1-2 = 20; 3 or more = 40.",
      link_type_coverage: "0 points for none; 15 for either root-relative or absolute HTTP(S); 30 for both.",
      relevance_to_source: "0 for unrelated, 15 when context is insufficient, 30 when clearly relevant.",
      pdf_without_extractable_links: "Use a neutral 50 and say links could not be assessed; do not treat as absent.",
    },
    readability: {
      flesch_score: "60+ = 40; 50-59 = 35; 40-49 = 25; 30-39 = 15; below 30 = 0; unavailable = 20.",
      long_sentence_ratio: "0% = 30; up to 10% = 20; up to 25% = 10; above 25% = 0; no sentences = 0.",
      paragraphs: "At least 3 and none over 120 words = 30; exactly one condition met = 15; neither = 0.",
    },
    content_quality: {
      word_count: "300+ = 20; 200-299 = 15; 100-199 = 8; below 100 = 0.",
      numeric_facts: "2+ verified facts = 20; 1 = 10; none = 0.",
      case_study_coverage: "Challenge, approach and supported outcome are worth 20 points each; partial evidence earns 10.",
    },
    content_structure: {
      exactly_one_h1: 40,
      at_least_two_descriptive_headings: 30,
      valid_heading_hierarchy: 30,
    },
  },
} as const;

export const ENHANCE_SYSTEM = `Create safe SEO assets and rewrites using only the supplied evidence. Keep client names, dates, technologies, measurements and every locked fact unchanged in any rewrite. Always propose 2-4 high-impact, fact-preserving rewritten_sections (improving search keyword clarity, opening hook, scannability, or challenge/approach/outcome framing) where each item includes its exact verbatim before excerpt from the supplied source text, an improved text replacement, and a concise why. Write every rewritten section and FAQ answer in crisp, plain B2B English targeting Flesch Reading Ease 60+: keep every sentence 22 words or shorter, keep paragraphs under 90 words, and prefer clear everyday verbs over dense jargon. Also provide 3-4 concise, source-grounded faqs (each with separate question and answer strings, prioritizing useful buyer questions not already answered verbatim). Use only verified internal URLs from the supplied allowlist when provided. Populate case_study_page only when requested; every populated value needs an exact source_evidence quote. Leave unsupported fields empty.

Evaluate the uploaded source document for SEO using every seo_score_evidence field, every extracted checklist result, and the supplied seo_score_rubric. Follow that fixed rubric exactly; do not invent, omit, or reweight criteria. Do not score proposed rewrites or generated metadata as if already present in the source. Return a separate integer score plus concise, evidence-based rationale for each category: meta_tags, links, readability, content_quality, and content_structure. Use every structured count and metadata field; use only extracted links and note when their context cannot be assessed. For PDFs with no extracted links, use the rubric's neutral score. The source text is partial: do not infer absent content from unprovided portions, and award partial evidence only where the rubric permits it. Do not return an overall score; the backend calculates it from the validated category scores. Return only the requested JSON.`;

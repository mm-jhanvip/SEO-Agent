# Backend services

These modules implement the document-processing and SEO workflow called by `src/server.ts`. `pipeline.ts` orchestrates the flow; the other services keep parsing, scoring, research, model access, and output generation separate.

## Responsibilities

- `parser.ts` extracts text, metadata, headings, and links from PDF, DOCX, Markdown, and HTML inputs and creates bounded model excerpts.
- `scorer.ts` produces factual SEO/readability checklist findings and supplies rule-based fallback metadata and structured data; the model assigns the displayed scores.
- `research.ts` gathers optional Google Suggest and competitor heading signals, validates public URLs, and prepares internal-link suggestions from the root `data/sitemap_urls.txt`.
- `llm.ts` calls Gemini or Ollama, validates structured responses and score/category consistency with Zod, and reports token usage. Provider and credentials come from server environment variables.
- `callBudget.ts` bounds language-model calls per analysis.
- `pipeline.ts` sequences parsing, checklist evaluation, research, model analysis and scoring, fact-preserving rewrite checks, and fallback handling.
- `assembler.ts` combines safe rewrites into optimized Markdown, builds JSON-LD, and exports DOCX content.
- `caseStudyPage.ts` checks source evidence and renders the page-generation brief using `backend/templates/CASE_STUDY_PAGE_TEMPLATE.md`.

## Dependencies and configuration

The service implementation uses the root workspace dependencies: `pdf-parse`, `mammoth`, and `cheerio` for input parsing/research, `zod` for model-response validation, and `docx` for exports. `dotenv` is loaded by the server. Gemini/Ollama options, API keys, timeout, and optional research settings are configured in the root `.env`; see [root setup](../../../README.md).

The pipeline intentionally treats external research as optional and falls back to deterministic recommendations if a model call fails. It sends bounded document slices, all extracted SEO fields and checklist signals, and the versioned rubric from `prompts.ts` to the model. Scores are omitted if model scoring is unavailable; it does not substitute a deterministic score. Rewrites that fail locked-fact checks are withheld.

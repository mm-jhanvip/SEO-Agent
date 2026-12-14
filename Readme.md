# Project: Token-Optimized Case Study SEO Agent

## 1. Goal & Architecture
Build a lightweight, free-tool Python application that ingests uploaded case studies (`.pdf`, `.docx`, `.md`, `.html`), runs deterministic on-page SEO checks first, gathers free keyword/SERP signals, and executes **at most 2 compact LLM calls** to produce a 0–100 SEO score, gap analysis, missing SEO assets, and fact-preserved content rewrites.

## 2. Tech Stack (100% Free / Open-Source)
- **Parsing & NLP:** `pymupdf` (`fitz`), `python-docx`, `beautifulsoup4`, `textstat`
- DOCX extraction includes body paragraphs and text inside Word tables, so both contribute to word counts and SEO analysis.
- DOCX hyperlink targets are extracted for the on-page links check.
- DOCX files can include plain-text CMS metadata lines (`Title:` or `Meta Title:`, `Meta description:` or `Meta Description:`, and optional `URL Slug:`). These fields are extracted separately from the case-study body and used for metadata checks.
- **Free SERP / Keywords:** `httpx` (Google Suggest endpoint `https://suggestqueries.google.com/complete/search`), `duckduckgo-search`
- **Orchestration & Schemas:** `langgraph` (`StateGraph`), `pydantic` v2
- **LLM Providers:** Local `Ollama` (`qwen2.5:7b` via `langchain-ollama`) or free-tier `Gemini` (`langchain-google-genai`), selected via `.env`
- **UI & Config:** `streamlit`, `python-dotenv`

## 3. Strict Token-Saving Rules (Mandatory)
1. **Python Before LLM:** Compute word count, readability, heading hierarchy, meta/link checks, and baseline score in pure Python before invoking any LLM.
2. **Input Slicing:** Never send full source documents to an LLM. Send only: `headings` (max 15), `intro` (first 250 words), `tail` (last 200 words), `locked_facts`, compact title-derived signals, checklist findings, and top 3 competitor `H1`–`H3` lists. Call 2 also receives the bundled static page template as fixed implementation guidance.
3. **Max 2 LLM Calls per Run:**
   - **Call 1 (`analyze_node`):** Extract `locked_facts` (numbers, metrics, tools, outcomes), classify search intent, cluster primary/secondary/long-tail keywords, list failed/warned SEO checklist items, review readability, and generate title-derived Google AI Overview queries with source-alignment checks. Snippets are shown only when the LLM confirms query relevance and claim support, quotes evidence found in the source, and meets the 40-60 word requirement.
   - **Call 2 (`enhance_node`):** Generate Meta Title, Meta Description, URL Slug, H1–H3 outline, FAQs, Image Alt Text, Internal/External Link suggestions, CTA, rewritten sections, final 0–100 score, and source-evidenced static case-study page content using `app/templates/CASE_STUDY_PAGE_TEMPLATE.md`.
4. **Compact JSON & Terse Prompts:** Use Pydantic `with_structured_output()` with short field names. Keep system prompts under 100 words.
5. **Fact-Lock Guardrail:** Every metric, percentage, client name, and tool in `locked_facts` must remain 100% unchanged in rewritten copy.

## 4. Exact File Structure to Generate
```text
seo-agent/
├── .env.example
├── requirements.txt
├── data/
│   └── sitemap_urls.txt
└── app/
    ├── __init__.py
    ├── templates/
    │   └── CASE_STUDY_PAGE_TEMPLATE.md
    ├── prompts.py           # Short (<100 words) system prompts
    ├── schemas.py           # Pydantic models for LLM structured outputs
    ├── services/
    │   ├── __init__.py
    │   ├── case_study_page.py # Evidence-checked static Next.js page brief
    │   ├── parser.py        # PDF, DOCX, MD, HTML extraction + slicing
    │   ├── seo_free.py      # Google Suggest + DuckDuckGo competitor H1-H3 scraper
    │   └── scorer.py        # Deterministic 0-60 baseline scorer & checklist checks
    ├── graph/
    │   ├── __init__.py
    │   ├── state.py         # LangGraph TypedDict state
    │   ├── nodes.py         # ingest -> research -> analyze -> enhance
    │   └── workflow.py      # Compiled StateGraph
    └── ui.py                # Streamlit app (upload, score gauge, checklist, diff, MD export)
```

## 5. Setup and Run

Install the dependencies with `python -m pip install -r requirements.txt`, then copy
`.env.example` to `.env`. Gemini is the default provider; set `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) in
`.env` using a Google AI Studio API key. The default model is `gemini-2.5-flash`.
Alternatively, set `LLM_PROVIDER=ollama`, start Ollama, and pull its configured model
with `ollama pull qwen2.5:7b`.

Run the interface from the project directory with `python -m streamlit run streamlit_app.py`.
The root launcher adds the project package path so imports work even if Streamlit
is started from another current directory. Add public page URLs to
`data/sitemap_urls.txt` (one URL per line) to enable context-matched internal-link
suggestions. Google Autocomplete expands a case-study title into at most eight
trigger queries with a five-second request timeout. Google Suggest and DuckDuckGo
research are optional: network failures are reported in the results without
preventing deterministic checks or the LLM stages.

The workflow slices document text before either LLM stage, caps competitor heading
lists at three, and invokes each LLM stage at most once per run. Rewrites that do not
preserve every locked fact are withheld.

The review workspace reports score categories, keyword intent, title-derived GEO
queries, Google Autocomplete suggestions, and factual direct-answer snippets in the
UI and Markdown export, alongside a What/Where/How checklist with copy-ready
replacements. The displayed 0–100 score is calculated deterministically from the
uploaded document's content length, metadata lengths, heading structure,
readability, and links; it does not use the LLM's suggested score. When the LLM is unavailable or unconfigured,
it generates metadata and an outline deterministically, displays the exact provider
error, and avoids unsafely rewriting copy without complete locked facts. Long-sentence
and dense-paragraph suggestions are enabled only after facts are extracted and are
checked against those locked facts.

The **Generate Case Study Page** action reuses the same workflow and Call 2; it does
not add an LLM request. It downloads a developer brief following the bundled
`CASE_STUDY_PAGE_TEMPLATE.md`, including the static route component, listing-card
entry, route registration, and final checks. Source-derived fields are included only
when the LLM's exact quoted evidence is found in the uploaded document. Unsupported
fields and image paths remain blank for developer review.

Technology names are checked against the website's `TECH_LOGOS` keys. Matching
names use the available logos; source-verified names without a key are retained
and use the website's monogram fallback.

For Streamlit Community Cloud, deploy `streamlit_app.py` from the `main` branch and
add `GEMINI_API_KEY`, `LLM_PROVIDER`, and `GEMINI_MODEL` in the app's Settings →
Secrets. The application reads Cloud secrets first and falls back to local `.env`
settings; never commit `.env` or paste credentials into source files.
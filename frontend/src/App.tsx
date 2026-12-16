import { ChangeEvent, DragEvent, FormEvent, KeyboardEvent, MouseEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { getSeoScoreBreakdown, SEO_SCORE_CATEGORIES } from "./seoScores";
import { PagePreviewData, StaticPagePreview } from "./StaticPagePreview";
import { AnalysisProgress, CelebrationToast, ScoreRing, useCountUp } from "./PlayfulWidgets";
import { GuidelinesModal } from "./GuidelinesPanel";

type AnalysisResult = {
  document?: unknown;
  baseline?: unknown;
  analysis?: unknown;
  research?: unknown;
  enhancement?: unknown;
  optimized_case_study?: unknown;
  case_study_page_markdown?: unknown;
  case_study_page_preview?: unknown;
  warnings?: unknown;
  errors?: unknown;
  llm_calls?: unknown;
  token_usage?: unknown;
};

type JsonRecord = Record<string, unknown>;
type ReviewTabId = "score" | "keywords" | "assets" | "rewrites" | "optimized" | "page";
type ReviewTab = { id: ReviewTabId; label: string };
type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "cso-theme";
const ACCEPTED_FILES = ".pdf,.docx,.md,.html,.htm";
const REVIEW_TABS: ReviewTab[] = [
  { id: "score", label: "Checklist & Score" },
  { id: "keywords", label: "Keywords, GEO & Competitors" },
  { id: "assets", label: "SEO Assets & JSON-LD" },
  { id: "rewrites", label: "Before & After Rewrites" },
  { id: "optimized", label: "Optimized Case Study" },
  { id: "page", label: "Static Page Preview" },
];

const CATEGORY_COLOR_VARS: Record<string, string> = {
  meta_tags: "var(--cat-meta)",
  content_quality: "var(--cat-quality)",
  content_structure: "var(--cat-structure)",
  readability: "var(--cat-readability)",
  links: "var(--cat-links)",
};

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "dark" || saved === "light") return saved;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asRecord(value: unknown): JsonRecord {
  return isRecord(value) ? value : {};
}

function textField(source: JsonRecord, key: string, fallback = ""): string {
  const value = source[key];
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : fallback;
}

function stringItems(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : [];
}

function recordItems(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function fileExtensionLabel(filename: string): string {
  const ext = filename.split(".").pop()?.toUpperCase();
  return ext && ext.length <= 5 ? ext : "DOC";
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parsePagePreview(value: unknown): PagePreviewData | null {
  if (!isRecord(value)) return null;
  const title = textField(value, "title");
  if (!title) return null;
  const faqs = recordItems(value.faqs)
    .map((item) => ({
      question: textField(item, "question"),
      answer: textField(item, "answer"),
    }))
    .filter((item) => item.question && item.answer);
  const fallbackSections = recordItems(value.fallback_sections)
    .map((item) => ({
      heading: textField(item, "heading", "Section"),
      paragraphs: stringItems(item.paragraphs),
      bullets: stringItems(item.bullets),
    }))
    .filter((item) => item.paragraphs.length > 0 || item.bullets.length > 0);

  return {
    title,
    slug: textField(value, "slug", "case-study"),
    meta_title: textField(value, "meta_title"),
    meta_description: textField(value, "meta_description"),
    client: textField(value, "client"),
    industry: textField(value, "industry"),
    role_team: textField(value, "role_team"),
    technologies: stringItems(value.technologies),
    overview: textField(value, "overview"),
    overview_secondary: textField(value, "overview_secondary"),
    challenge: textField(value, "challenge"),
    solution: textField(value, "solution"),
    approach: textField(value, "approach"),
    before_state: textField(value, "before_state"),
    after_state: textField(value, "after_state"),
    results: stringItems(value.results),
    features: stringItems(value.features),
    delivery_phases: stringItems(value.delivery_phases),
    listing_summary: textField(value, "listing_summary"),
    faqs,
    cta: textField(value, "cta"),
    fallback_sections: fallbackSections,
  };
}

function toMarkdown(value: unknown): string {
  if (typeof value === "string") return value;
  if (isRecord(value)) {
    for (const key of ["publish_markdown", "clean_body_markdown", "markdown", "content", "text", "body"]) {
      if (typeof value[key] === "string") return value[key] as string;
    }
  }
  return value === undefined || value === null ? "" : JSON.stringify(value, null, 2) ?? "";
}

function extractJsonLd(markdown: string): string {
  const match = markdown.match(/<script\s+type=["']application\/ld\+json["']\s*>([\s\S]*?)<\/script>/i);
  if (!match) return "";
  try {
    return JSON.stringify(JSON.parse(match[1]), null, 2);
  } catch {
    return match[1].trim();
  }
}

function downloadText(filename: string, text: string, type: string): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function BrandLogo() {
  return (
    <svg className="brand-logo-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <rect width="36" height="36" rx="9" fill="#E05A3F" />
      <path
        d="M11 9.5H21L25 13.5V25.5C25 26.3284 24.3284 27 23.5 27H11C10.1716 27 9.5 26.3284 9.5 25.5V11C9.5 10.1716 10.1716 9.5 11 9.5Z"
        fill="#F8FAFC"
      />
      <path d="M20.5 9.5V13.2C20.5 13.6418 20.8582 14 21.3 14H25" fill="#F4C5BA" />
      <rect x="12.5" y="14.5" width="5.5" height="1.8" rx="0.9" fill="#0F172A" />
      <rect x="12.5" y="18" width="9.5" height="1.6" rx="0.8" fill="#CBD5E1" />
      <path
        d="M12.5 23.4L15.4 20.8L17.6 22.5L21.8 18.6"
        stroke="#E05A3F"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 18.6H21.8V20.9"
        stroke="#E05A3F"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg className="theme-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="3.6" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M10 2.5V4.2M10 15.8V17.5M2.5 10H4.2M15.8 10H17.5M4.7 4.7L5.9 5.9M14.1 14.1L15.3 15.3M15.3 4.7L14.1 5.9M5.9 14.1L4.7 15.3"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg className="theme-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M15.9 12.6A6.4 6.4 0 0 1 7.4 4.1a6.5 6.5 0 1 0 8.5 8.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UploadMark() {
  return (
    <svg className="upload-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 15V4M12 4L7.5 8.5M12 4L16.5 8.5M4 16.5V18C4 19.1046 4.89543 20 6 20H18C19.1046 20 20 19.1046 20 18V16.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SectionBlock({
  title,
  description,
  children,
  className = "",
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`surface-box ${className}`}>
      <div className="box-head">
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children}
    </section>
  );
}

function ScoreMetric({
  label,
  score,
  rationale,
  overall = false,
  colorVar = "var(--accent)",
}: {
  label: string;
  score: number | null;
  rationale?: string | null;
  overall?: boolean;
  colorVar?: string;
}) {
  const animated = useCountUp(score, 750);
  const scoreText = animated === null ? "—" : String(animated);
  const caption = rationale?.trim()
    || (score === null
      ? "AI assessment unavailable; no static score is substituted."
      : overall
        ? "Average across all five SEO categories."
        : "Model assessment based on extracted signals.");

  if (overall) {
    return (
      <article className="score-cell score-cell-overall">
        <div className="score-overall-layout">
          <ScoreRing score={score} size={90} strokeWidth={8} colorVar="var(--accent)" label={label} />
          <div className="score-overall-text">
            <span className="score-cell-label">{label}</span>
            <p className="score-cell-caption">{caption}</p>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="score-cell">
      <div className="score-cell-top">
        <span className="score-cell-label">{label}</span>
        <span className="score-cat-swatch" style={{ background: colorVar }} aria-hidden="true" />
      </div>
      <strong>{scoreText}<small>/100</small></strong>
      <div
        className="score-track"
        role="progressbar"
        aria-label={`${label}: ${score === null ? "unavailable" : Math.round(score)} out of 100`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={score === null ? undefined : Math.round(score)}
      >
        <span style={{ width: `${score === null ? 0 : Math.max(0, Math.min(100, score))}%`, background: colorVar }} />
      </div>
      <p className="score-cell-caption">{caption}</p>
    </article>
  );
}

function SeoFinding({ check }: { check: JsonRecord }) {
  const status = textField(check, "status", "warn");
  const statusLabel = status === "pass" ? "Looks good" : status === "fail" ? "Needs attention" : "Could improve";

  return (
    <article className="finding-row">
      <div className="finding-heading">
        <div>
          <h4>{textField(check, "item", "SEO check")}</h4>
          <span className="finding-location">{textField(check, "location", "Document")}</span>
        </div>
        <span className={`finding-status finding-status-${status}`}>{statusLabel}</span>
      </div>
      <p className="finding-action">{textField(check, "action", "Review this part of the document.")}</p>
      <details>
        <summary>Current finding and suggested example</summary>
        <dl className="finding-details">
          <div><dt>Current finding</dt><dd>{textField(check, "current", "No current detail available.")}</dd></div>
          <div><dt>Suggested example</dt><dd><pre>{textField(check, "replacement", "No example available.")}</pre></dd></div>
        </dl>
      </details>
    </article>
  );
}

function KeywordGroup({ title, items, emptyText }: { title: string; items: string[]; emptyText: string }) {
  return (
    <section className="keyword-group">
      <h3>{title}</h3>
      {items.length ? (
        <ul className="term-list">{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
      ) : <p className="empty-copy">{emptyText}</p>}
    </section>
  );
}

function AssetRow({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="asset-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [generatePage, setGeneratePage] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [docxDownloaded, setDocxDownloaded] = useState(false);
  const [copiedOptimized, setCopiedOptimized] = useState(false);
  const [celebrationMessage, setCelebrationMessage] = useState("");
  const [optimizedView, setOptimizedView] = useState<"clean" | "publish">("clean");
  const [activeTab, setActiveTab] = useState<ReviewTabId>("score");
  const [guidelinesOpen, setGuidelinesOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "dark" ? "#0e1014" : "#f8fafc");
    }
  }, [theme]);

  function celebrate(message: string) {
    setCelebrationMessage("");
    window.requestAnimationFrame(() => setCelebrationMessage(message));
    window.setTimeout(() => {
      setCelebrationMessage((current) => (current === message ? "" : current));
    }, 3200);
  }

  const optimizedMarkdown = useMemo(() => toMarkdown(result?.optimized_case_study), [result]);
  const optimizedCopy = asRecord(result?.optimized_case_study);
  const optimizedBodyMarkdown = textField(optimizedCopy, "clean_body_markdown", optimizedMarkdown);
  const generatedMarkdown = useMemo(() => toMarkdown(result?.case_study_page_markdown), [result]);
  const pagePreview = useMemo(() => parsePagePreview(result?.case_study_page_preview), [result]);

  function toggleTheme() {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }

  function applySelectedFile(selected: File | null) {
    setFile(selected);
    setError("");
    setResult(null);
    setActiveTab("score");
  }

  function clearSelectedFile(event?: MouseEvent<HTMLButtonElement>) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
    setFile(null);
    setIsDragging(false);
    setError("");
    setResult(null);
    setActiveTab("score");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    applySelectedFile(event.target.files?.[0] ?? null);
  }

  function handleDragOver(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    if (!loading) setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (loading) return;
    const dropped = event.dataTransfer.files?.[0] ?? null;
    if (dropped) applySelectedFile(dropped);
  }

  function arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  }

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setError("Choose or drop a PDF, DOCX, Markdown, or HTML file to get started.");
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError("");
    setResult(null);
    setActiveTab("score");

    try {
      const fileBytes = await file.arrayBuffer();
      if (controller.signal.aborted) return;
      const contentBase64 = arrayBufferToBase64(fileBytes);
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        redirect: "manual",
        signal: controller.signal,
        body: JSON.stringify({
          filename: file.name,
          contentBase64,
          generateCaseStudyPage: generatePage,
        }),
      });
      if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
        throw new Error("Your preview session expired. Refresh the preview page and try analyzing again.");
      }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const stage = isRecord(payload) && typeof payload.stage === "string" ? payload.stage : "";
        const stageLabels: Record<string, string> = {
          upload: "Upload failed",
          "file-validation": "File validation failed",
          "text-extraction": "Text extraction failed",
          analysis: "Analysis failed",
          request: "Request failed",
        };
        const stageLabel = stageLabels[stage];
        const message = (isRecord(payload) && typeof payload.error === "string" && payload.error) ||
          (isRecord(payload) && typeof payload.message === "string" && payload.message) ||
          `Analysis failed (${response.status}). Please try again.`;
        throw new Error(stageLabel ? `${stageLabel}: ${message}` : message);
      }
      setResult(payload as AnalysisResult);
      setActiveTab("score");
      celebrate("Audit complete — your scores, rewrites, and static page preview are ready.");
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setError(reason instanceof Error ? reason.message : "Something went wrong while analyzing your file.");
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setLoading(false);
    }
  }

  async function exportDocx() {
    if (!result?.optimized_case_study || !result.enhancement) return;
    setExporting(true);
    setDocxDownloaded(false);
    setError("");
    try {
      const response = await fetch("/api/export/docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        redirect: "manual",
        body: JSON.stringify({
          optimized_case_study: result.optimized_case_study,
          enhancement: result.enhancement,
        }),
      });
      if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
        throw new Error("Your preview session expired. Refresh the preview page and try exporting again.");
      }
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(
          (isRecord(detail) && typeof detail.error === "string" && detail.error) ||
          `DOCX export failed (${response.status}).`,
        );
      }
      const bytes = await response.arrayBuffer();
      if (!bytes.byteLength) throw new Error("The server returned an empty DOCX file.");
      const blob = new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      const slugValue = textField(asRecord(result.enhancement), "slug", "optimized-case-study")
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-|-$/g, "");
      const filename = `${slugValue || "optimized-case-study"}-optimized.docx`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setDocxDownloaded(true);
      celebrate(`Exported ${filename} with full SEO metadata and styling.`);
      window.setTimeout(() => setDocxDownloaded(false), 3000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to export the DOCX.");
    } finally {
      setExporting(false);
    }
  }

  async function copyOptimizedText(text: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedOptimized(true);
      window.setTimeout(() => setCopiedOptimized(false), 2500);
    } catch {
      setError("Could not copy to clipboard. Use Download Markdown or Export DOCX instead.");
    }
  }

  const baseline = asRecord(result?.baseline);
  const analysis = asRecord(result?.analysis);
  const research = asRecord(result?.research);
  const enhancement = asRecord(result?.enhancement);
  const optimizedResult = asRecord(result?.optimized_case_study);
  const scoreProjection = asRecord(optimizedResult.score_projection);
  const projectedOverallCurrent = typeof scoreProjection.overall_current === "number" ? scoreProjection.overall_current : null;
  const projectedOverallAfter = typeof scoreProjection.overall_projected === "number" ? scoreProjection.overall_projected : null;
  const projectedOverallDelta = typeof scoreProjection.overall_delta === "number" ? scoreProjection.overall_delta : 0;
  const projectedCategories = recordItems(scoreProjection.categories);
  const remainingOpportunities = stringItems(scoreProjection.remaining_opportunities);
  const appliedChanges = stringItems(optimizedResult.applied_changes);
  const scoreBreakdown = getSeoScoreBreakdown(enhancement.score, enhancement.score_breakdown);
  const scoreFallbackReason = textField(enhancement, "fallback_reason");
  const baselineChecks = recordItems(baseline.checks);
  const overview = asRecord(analysis.ai_overview_keywords);
  const overviewQueries = stringItems(overview.ai_overview_queries);
  const overviewAnswers = stringItems(overview.direct_answer_snippets);
  const overviewResults = recordItems(overview.alignment_results);
  const competitors = recordItems(research.competitors);
  const rewrites = recordItems(enhancement.rewritten_sections);
  const sentenceRewrites = recordItems(baseline.sentence_rewrites);
  const readabilityReview = asRecord(analysis.readability_review);
  const jsonLd = extractJsonLd(optimizedMarkdown);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % REVIEW_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + REVIEW_TABS.length) % REVIEW_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = REVIEW_TABS.length - 1;
    else return;

    event.preventDefault();
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    setActiveTab(REVIEW_TABS[nextIndex].id);
    buttons?.[nextIndex]?.focus();
  }

  return (
    <div className="app-shell">
      <CelebrationToast message={celebrationMessage} />
      <GuidelinesModal
        open={guidelinesOpen}
        hasResults={Boolean(result)}
        onClose={() => setGuidelinesOpen(false)}
        onOpenTab={(tab) => setActiveTab(tab)}
      />

      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/" aria-label="Case Study Optimizer home">
            <span className="brand-mark"><BrandLogo /></span>
            <span className="brand-name">Case Study <span className="brand-light">Optimizer</span></span>
          </a>
          <div className="topbar-actions">
            <button
              type="button"
              className="theme-toggle"
              onClick={() => setGuidelinesOpen(true)}
            >
              <span>Guidelines</span>
            </button>
            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-pressed={theme === "dark"}
            >
              <span className={`theme-icon-wrap ${theme === "dark" ? "is-dark" : ""}`}>
                {theme === "dark" ? <SunIcon /> : <MoonIcon />}
              </span>
              <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        <section className="intro">
          <h1>Turn your case studies into search-ready content.</h1>
          <p>Drop in a draft to run an evidence-based SEO audit, generate fact-checked rewrites, export styled Word or Markdown documents, and preview a live static portfolio page.</p>
        </section>

        <section className="workspace">
          <div className="surface-box upload-box">
            <div className="box-head">
              <h2>Upload your case study</h2>
              <p>Drag and drop a document below to uncover the highest-impact improvements first.</p>
            </div>
            <form onSubmit={analyze}>
              <label
                className={`drop-zone ${file ? "has-file" : ""} ${isDragging ? "is-dragging" : ""}`}
                onDragEnter={handleDragOver}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_FILES}
                  onChange={chooseFile}
                  aria-label="Upload a case study"
                  disabled={loading}
                />
                {file ? (
                  <div className="selected-file-chip">
                    <span className="file-ext-badge">{fileExtensionLabel(file.name)}</span>
                    <div className="selected-file-meta">
                      <span className="drop-title">{file.name}</span>
                      <span className="drop-hint">{formatFileSize(file.size)} — click or drop another file to replace</span>
                    </div>
                    <button
                      type="button"
                      className="file-cancel-btn"
                      onClick={clearSelectedFile}
                      aria-label={`Remove ${file.name} and choose a new file`}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="upload-icon" aria-hidden="true"><UploadMark /></span>
                    <span className="drop-title">
                      {isDragging ? "Drop it right here to load your draft" : "Drop your case study here, or browse"}
                    </span>
                    <span className="drop-hint">Supports PDF, DOCX, Markdown, and HTML files</span>
                  </>
                )}
              </label>

              <label className="generation-option">
                <input
                  type="checkbox"
                  checked={generatePage}
                  onChange={(event) => setGeneratePage(event.target.checked)}
                  disabled={loading}
                />
                <span className="checkmark" aria-hidden="true">✓</span>
                <span>
                  <strong>Generate static case study page</strong>
                  <small>Build an interactive portfolio preview with switchable page themes, standalone HTML, and a Markdown brief.</small>
                </span>
              </label>

              <div className="analyze-actions-row">
                <button className="button button-primary analyze-button" type="submit" disabled={loading}>
                  {loading ? <><span className="spinner" /> Running SEO audit…</> : "Analyze case study"}
                </button>
                {(loading || file) && (
                  <button
                    type="button"
                    className="button button-outline cancel-file-button"
                    onClick={clearSelectedFile}
                  >
                    {loading ? "Cancel audit" : "Clear file"}
                  </button>
                )}
              </div>

              {loading && file && <AnalysisProgress filename={file.name} />}
            </form>
          </div>

          <aside className="surface-box guide-box">
            <div className="box-head">
              <h2>Pre-upload checklist</h2>
              <p>Include these five building blocks for stronger search visibility:</p>
            </div>
            <ul className="seo-guide-list">
              <li>
                <span className="guide-swatch" style={{ background: "var(--cat-meta)" }} aria-hidden="true" />
                <div><strong>Meta tags</strong><span>Add “Title:” (50–60 characters) and “Meta Description:” (140–160 characters).</span></div>
              </li>
              <li>
                <span className="guide-swatch" style={{ background: "var(--cat-quality)" }} aria-hidden="true" />
                <div><strong>Useful content</strong><span>Write at least 300 words with two or more verified project metrics.</span></div>
              </li>
              <li>
                <span className="guide-swatch" style={{ background: "var(--cat-structure)" }} aria-hidden="true" />
                <div><strong>Clear structure</strong><span>Use one descriptive H1, at least two section headings, and sequential heading levels.</span></div>
              </li>
              <li>
                <span className="guide-swatch" style={{ background: "var(--cat-readability)" }} aria-hidden="true" />
                <div><strong>Readable writing</strong><span>Aim for Flesch 50+, keep sentences to 25 words or fewer, and keep paragraphs under 120 words.</span></div>
              </li>
              <li>
                <span className="guide-swatch" style={{ background: "var(--cat-links)" }} aria-hidden="true" />
                <div><strong>Relevant links</strong><span>Include 3+ useful links mixing internal pages (services, case studies, contact) and external docs.</span></div>
              </li>
            </ul>
            <p className="seo-guide-note">Embedded PDF hyperlinks are extracted automatically, while DOCX, HTML, and Markdown give the cleanest link detection.</p>
          </aside>
        </section>

        {error && <div className="alert alert-error" role="alert">{error}</div>}

        {result && (
          <section className="results" aria-live="polite">
            <div className="surface-box results-header-box">
              <div className="results-heading">
                <div>
                  <h2>SEO review</h2>
                  <p>Animated category scores, projected gains, and publishable assets for your case study.</p>
                </div>
                <div className="download-actions">
                  {pagePreview && (
                    <button
                      className="button button-outline"
                      type="button"
                      onClick={() => setActiveTab("page")}
                    >
                      Preview static page
                    </button>
                  )}
                  {optimizedMarkdown && (
                    <button
                      className="button button-outline"
                      type="button"
                      onClick={() => downloadText("optimized-case-study.md", optimizedMarkdown, "text/markdown;charset=utf-8")}
                    >
                      Download Markdown
                    </button>
                  )}
                  {result.optimized_case_study != null && result.enhancement != null && (
                    <button className="button button-primary" type="button" onClick={exportDocx} disabled={exporting}>
                      {exporting ? "Preparing DOCX…" : docxDownloaded ? "DOCX Downloaded" : "Export DOCX"}
                    </button>
                  )}
                </div>
              </div>

              <div className="review-tabs" role="tablist" aria-label="SEO review sections">
                {REVIEW_TABS.map((tab, index) => (
                  <button
                    className="review-tab"
                    type="button"
                    id={`review-tab-${tab.id}`}
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    aria-controls="review-panel"
                    tabIndex={activeTab === tab.id ? 0 : -1}
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="review-panel"
              id="review-panel"
              role="tabpanel"
              aria-labelledby={`review-tab-${activeTab}`}
              tabIndex={0}
            >
              {activeTab === "score" && (
                <div className="review-section">
                  <section className="surface-box" aria-labelledby="score-section-title">
                    <div className="box-head">
                      <h2 id="score-section-title">SEO score breakdown</h2>
                      <p>Every category is evaluated from extracted checks and verified document evidence.</p>
                    </div>
                    <div className="score-grid">
                      <ScoreMetric label="Overall SEO Score" score={scoreBreakdown.overall} overall />
                      {scoreBreakdown.categories.map((categoryScore) => (
                        <ScoreMetric
                          key={categoryScore.key}
                          label={categoryScore.label}
                          score={categoryScore.score}
                          rationale={categoryScore.rationale}
                          colorVar={CATEGORY_COLOR_VARS[categoryScore.key] ?? "var(--accent)"}
                        />
                      ))}
                    </div>
                    {scoreBreakdown.overall === null && scoreFallbackReason && (
                      <div className="alert alert-error score-alert" role="status">
                        AI scoring could not complete: {scoreFallbackReason}
                      </div>
                    )}
                    {projectedOverallCurrent !== null && projectedOverallAfter !== null && (
                      <div className="projection-summary-bar">
                        <p>
                          Applying the generated changes brings your projected score from{" "}
                          <strong>{projectedOverallCurrent}/100</strong> to{" "}
                          <strong>{projectedOverallAfter}/100</strong>
                          {projectedOverallDelta > 0
                            ? <span className="delta-inline"> (+{projectedOverallDelta} pts)</span>
                            : <span className="delta-inline delta-inline-muted"> (automated checks optimized)</span>}
                        </p>
                        <button
                          type="button"
                          className="button button-primary button-small"
                          onClick={() => setActiveTab("optimized")}
                        >
                          View optimized copy
                        </button>
                      </div>
                    )}
                  </section>

                  <section className="surface-box" aria-labelledby="checklist-title">
                    <div className="box-head">
                      <h2 id="checklist-title">SEO checklist</h2>
                      <p>Each item explains what was checked, where it applies, and a practical next step.</p>
                    </div>
                    {baselineChecks.length ? (
                      <div className="check-groups">
                        {SEO_SCORE_CATEGORIES.map((category) => {
                          const checks = baselineChecks.filter((item) => item.category === category.key);
                          const categoryScore = scoreBreakdown.categories.find((item) => item.key === category.key);
                          if (!checks.length) return null;
                          return (
                            <section className="check-group" key={category.key}>
                              <div className="check-group-heading">
                                <div className="check-group-title">
                                  <span
                                    className="score-cat-swatch"
                                    style={{ background: CATEGORY_COLOR_VARS[category.key] ?? "var(--accent)" }}
                                    aria-hidden="true"
                                  />
                                  <h3>{category.label}</h3>
                                </div>
                                {categoryScore?.score !== null && categoryScore?.score !== undefined && (
                                  <span className="tabular-num">{Math.round(categoryScore.score)}/100</span>
                                )}
                              </div>
                              <div className="finding-list">
                                {checks.map((check, index) => <SeoFinding key={`${textField(check, "item")}-${index}`} check={check} />)}
                              </div>
                            </section>
                          );
                        })}
                      </div>
                    ) : <p className="empty-copy">No SEO checklist was returned for this document.</p>}
                  </section>
                </div>
              )}

              {activeTab === "keywords" && (
                <div className="review-section">
                  <div className="split-columns">
                    <SectionBlock title="Keyword opportunities">
                      <KeywordGroup
                        title="Primary keywords"
                        items={stringItems(analysis.primary_keywords)}
                        emptyText="No primary keywords were identified."
                      />
                      <KeywordGroup
                        title="Related keywords"
                        items={stringItems(analysis.secondary_keywords)}
                        emptyText="No related keywords were identified."
                      />
                      <KeywordGroup
                        title="Long-tail keywords"
                        items={stringItems(analysis.long_tail_keywords)}
                        emptyText="No long-tail keywords were identified."
                      />
                      <p className="intent-summary"><strong>Search intent:</strong> {textField(analysis, "intent", "Not classified")}</p>
                    </SectionBlock>

                    <SectionBlock title="Research signals">
                      <p className="research-query">{textField(research, "query", "No research query available.")}</p>
                      <KeywordGroup
                        title="Suggested searches"
                        items={stringItems(research.suggestions)}
                        emptyText="No external search suggestions were returned."
                      />
                      <KeywordGroup
                        title="Core topic terms"
                        items={stringItems(asRecord(research.title_terms).title_core_terms)}
                        emptyText="No title terms were identified."
                      />
                    </SectionBlock>
                  </div>

                  <SectionBlock title="Generative search answers">
                    {overviewQueries.length ? (
                      <div className="flat-list">
                        {overviewQueries.map((query, index) => {
                          const alignment = overviewResults.find((item) => textField(item, "query") === query);
                          const answer = overviewAnswers[index] ?? "";
                          return (
                            <article className="flat-row" key={`${query}-${index}`}>
                              <div className="flat-row-heading">
                                <h4>{query}</h4>
                                <span className={alignment?.verified === true ? "verification verified" : "verification"}>
                                  {alignment?.verified === true ? "Source checked" : "Review answer"}
                                </span>
                              </div>
                              {answer ? <p>{answer}</p> : <p className="empty-copy">No answer snippet was generated for this query.</p>}
                            </article>
                          );
                        })}
                      </div>
                    ) : <p className="empty-copy">No generative-search questions were identified.</p>}
                  </SectionBlock>

                  <SectionBlock title="Competitor headings">
                    {competitors.length ? (
                      <div className="flat-list">
                        {competitors.map((competitor, index) => (
                          <article className="flat-row competitor-row" key={`${textField(competitor, "url")}-${index}`}>
                            <h4>{textField(competitor, "url", `Competitor ${index + 1}`)}</h4>
                            <ul>
                              {recordItems(competitor.headings).map((heading, headingIndex) => (
                                <li key={`${textField(heading, "text")}-${headingIndex}`}>
                                  <span>{textField(heading, "level").toUpperCase()}</span>
                                  {textField(heading, "text")}
                                </li>
                              ))}
                            </ul>
                          </article>
                        ))}
                      </div>
                    ) : <p className="empty-copy">No competitor heading data was available.</p>}
                  </SectionBlock>
                </div>
              )}

              {activeTab === "assets" && (
                <div className="review-section">
                  <SectionBlock title="Metadata & page structure">
                    <dl className="asset-table">
                      <AssetRow
                        label={`Meta title${textField(enhancement, "meta_title") ? ` (${textField(enhancement, "meta_title").length} chars)` : ""}`}
                        value={textField(enhancement, "meta_title")}
                      />
                      <AssetRow
                        label={`Meta description${textField(enhancement, "meta_description") ? ` (${textField(enhancement, "meta_description").length} chars)` : ""}`}
                        value={textField(enhancement, "meta_description")}
                      />
                      <AssetRow label="URL slug" value={textField(enhancement, "slug")} />
                      <AssetRow label="Suggested H1" value={textField(enhancement, "h1_suggestion")} />
                    </dl>
                    {!textField(enhancement, "meta_title") && !textField(enhancement, "meta_description") && (
                      <p className="empty-copy">No metadata recommendations were returned.</p>
                    )}
                    <KeywordGroup title="Suggested heading outline" items={stringItems(enhancement.outline)} emptyText="No outline was suggested." />
                  </SectionBlock>

                  <div className="split-columns">
                    <SectionBlock title="FAQs & image alt text">
                      {recordItems(enhancement.faqs).length ? (
                        <div className="flat-list">
                          {recordItems(enhancement.faqs).map((faq, index) => (
                            <article className="flat-row" key={`${textField(faq, "question")}-${index}`}>
                              <h4>{textField(faq, "question")}</h4>
                              <p>{textField(faq, "answer")}</p>
                            </article>
                          ))}
                        </div>
                      ) : <p className="empty-copy">No FAQ suggestions were returned.</p>}
                      <KeywordGroup title="Image alt text" items={stringItems(enhancement.image_alt_text)} emptyText="No image alt text was suggested." />
                    </SectionBlock>

                    <SectionBlock title="Links & call to action">
                      <KeywordGroup title="Internal links" items={stringItems(enhancement.internal_links)} emptyText="No verified sitemap URLs configured yet. Use the examples below to add your own." />
                      <KeywordGroup title="External links" items={stringItems(enhancement.external_links)} emptyText="No external links were suggested." />
                      <div className="link-examples-guide">
                        <h4>Examples of links that improve your Links score</h4>
                        <div className="link-examples-columns">
                          <div>
                            <strong>Internal links (your own website)</strong>
                            <ul>
                              <li>Service pages: <code>/services/sql-optimization</code></li>
                              <li>Related case studies: <code>/case-studies/logistics-platform</code></li>
                              <li>Capability pages: <code>/capabilities/dotnet-development</code></li>
                              <li>Contact page: <code>/contact</code></li>
                            </ul>
                          </div>
                          <div>
                            <strong>External links (authoritative sources)</strong>
                            <ul>
                              <li>Official tech docs (Microsoft SQL, .NET, AWS SQS/S3)</li>
                              <li>Client or product website homepage</li>
                              <li>Industry standards or benchmark reports</li>
                            </ul>
                          </div>
                        </div>
                      </div>
                      <dl className="asset-table">
                        <AssetRow label="Call to action" value={textField(enhancement, "cta")} />
                      </dl>
                    </SectionBlock>
                  </div>

                  {jsonLd && (
                    <SectionBlock title="Structured data (JSON-LD)">
                      <pre className="code-preview">{jsonLd}</pre>
                    </SectionBlock>
                  )}
                </div>
              )}

              {activeTab === "rewrites" && (
                <div className="review-section">
                  <SectionBlock title="Recommended content rewrites">
                    {rewrites.length ? (
                      <div className="flat-list">
                        {rewrites.map((rewrite, index) => (
                          <article className="rewrite-row" key={`${textField(rewrite, "location", textField(rewrite, "section"))}-${index}`}>
                            <div className="rewrite-heading">
                              <h4>{textField(rewrite, "location", textField(rewrite, "section", "Suggested improvement"))}</h4>
                              {textField(rewrite, "why") && <p>{textField(rewrite, "why")}</p>}
                            </div>
                            <div className="rewrite-columns">
                              <div><span>Current copy</span><p>{textField(rewrite, "before", "Original excerpt not supplied.")}</p></div>
                              <div><span>Suggested copy</span><p>{textField(rewrite, "text", "No rewrite supplied.")}</p></div>
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : <p className="empty-copy">No content rewrites were suggested for this document.</p>}
                  </SectionBlock>

                  <div className="split-columns">
                    <SectionBlock title="Readability review">
                      <p className="review-summary">{textField(readabilityReview, "summary", "No additional readability summary was returned.")}</p>
                      <KeywordGroup title="What works" items={stringItems(readabilityReview.strengths)} emptyText="No strengths were listed." />
                      <KeywordGroup title="Suggested improvements" items={stringItems(readabilityReview.improvements)} emptyText="No further improvements were listed." />
                    </SectionBlock>

                    <SectionBlock title="Sentence-level suggestions">
                      {sentenceRewrites.length ? (
                        <div className="flat-list">
                          {sentenceRewrites.map((rewrite, index) => (
                            <article className="flat-row sentence-rewrite" key={`${textField(rewrite, "location")}-${index}`}>
                              <span className="sentence-label">{textField(rewrite, "location", `Sentence ${index + 1}`)}</span>
                              <p><strong>Before:</strong> {textField(rewrite, "before")}</p>
                              <p><strong>After:</strong> {textField(rewrite, "after")}</p>
                            </article>
                          ))}
                        </div>
                      ) : <p className="empty-copy">No sentence-level rewrite examples were generated.</p>}
                    </SectionBlock>
                  </div>
                </div>
              )}

              {activeTab === "optimized" && (
                <div className="review-section">
                  {projectedOverallCurrent !== null && projectedOverallAfter !== null && (
                    <section className="surface-box" aria-labelledby="projection-title">
                      <div className="box-head box-head-split">
                        <div>
                          <h2 id="projection-title">Projected score after applying changes</h2>
                          <p>Comparison of your uploaded document against the assembled optimized version.</p>
                        </div>
                        <div className="projection-hero-ring">
                          <ScoreRing
                            score={projectedOverallAfter}
                            size={76}
                            strokeWidth={7}
                            colorVar="var(--cat-quality)"
                            label="Projected overall SEO score"
                          />
                          <div className="projection-hero-meta">
                            <span className="projection-before-label">From {projectedOverallCurrent}/100</span>
                            <span className={`delta-badge ${projectedOverallDelta > 0 ? "" : "delta-badge-muted"}`}>
                              {projectedOverallDelta > 0 ? `+${projectedOverallDelta} pts lift` : "Score maintained"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {projectedCategories.length > 0 && (
                        <div className="projection-grid">
                          {projectedCategories.map((cat) => {
                            const key = textField(cat, "key", textField(cat, "label"));
                            const label = textField(cat, "label", key);
                            const curr = typeof cat.current === "number" ? cat.current : 0;
                            const proj = typeof cat.projected === "number" ? cat.projected : curr;
                            const delta = typeof cat.delta === "number" ? cat.delta : proj - curr;
                            const reason = textField(cat, "reason");
                            const color = CATEGORY_COLOR_VARS[key] ?? "var(--accent)";
                            return (
                              <article className="projection-cell" key={key}>
                                <div className="projection-cell-head">
                                  <span>{label}</span>
                                  <span className={`delta-inline ${delta > 0 ? "" : "delta-inline-muted"}`}>
                                    {delta > 0 ? `+${delta}` : "0"}
                                  </span>
                                </div>
                                <div className="projection-scores">
                                  <span>{curr}</span>
                                  <span className="projection-sep">to</span>
                                  <strong>{proj}<small>/100</small></strong>
                                </div>
                                <div className="score-track projection-track" aria-hidden="true">
                                  <span className="track-projected" style={{ width: `${Math.max(0, Math.min(100, proj))}%`, background: color, opacity: 0.35 }} />
                                  <span className="track-current" style={{ width: `${Math.max(0, Math.min(100, curr))}%`, background: color }} />
                                </div>
                                {reason && <p className="score-cell-caption">{reason}</p>}
                              </article>
                            );
                          })}
                        </div>
                      )}

                      {remainingOpportunities.length > 0 && (
                        <div className="opportunity-note">
                          <strong>Additional points requiring your verified source facts:</strong>
                          <ul>
                            {remainingOpportunities.map((item, index) => <li key={index}>{item}</li>)}
                          </ul>
                        </div>
                      )}
                    </section>
                  )}

                  {appliedChanges.length > 0 && (
                    <SectionBlock title="Changes applied to this version">
                      <ul className="applied-changes-list">
                        {appliedChanges.map((change, index) => <li key={`${change}-${index}`}>{change}</li>)}
                      </ul>
                    </SectionBlock>
                  )}

                  <SectionBlock title="Optimized case study" className="markdown-section">
                    <div className="optimized-toolbar">
                      <div className="view-toggle" role="group" aria-label="Optimized content format">
                        <button
                          type="button"
                          className={`toggle-btn ${optimizedView === "clean" ? "active" : ""}`}
                          onClick={() => setOptimizedView("clean")}
                        >
                          Clean Copy
                        </button>
                        <button
                          type="button"
                          className={`toggle-btn ${optimizedView === "publish" ? "active" : ""}`}
                          onClick={() => setOptimizedView("publish")}
                        >
                          Publish Markdown + JSON-LD
                        </button>
                      </div>
                      <div className="download-actions">
                        <button
                          type="button"
                          className="button button-outline button-small"
                          onClick={() => copyOptimizedText(optimizedView === "clean" ? optimizedBodyMarkdown : optimizedMarkdown)}
                        >
                          {copiedOptimized ? "Copied" : "Copy text"}
                        </button>
                        {optimizedMarkdown && (
                          <button
                            type="button"
                            className="button button-outline button-small"
                            onClick={() => downloadText(
                              `${textField(enhancement, "slug", "optimized-case-study") || "optimized-case-study"}.md`,
                              optimizedView === "clean" ? optimizedBodyMarkdown : optimizedMarkdown,
                              "text/markdown;charset=utf-8",
                            )}
                          >
                            Download .md
                          </button>
                        )}
                        <button
                          type="button"
                          className="button button-primary button-small"
                          onClick={exportDocx}
                          disabled={exporting}
                        >
                          {exporting ? "Preparing DOCX…" : docxDownloaded ? "DOCX Downloaded" : "Download DOCX"}
                        </button>
                      </div>
                    </div>
                    {(optimizedView === "clean" ? optimizedBodyMarkdown : optimizedMarkdown)
                      ? <pre className="markdown-preview">{optimizedView === "clean" ? optimizedBodyMarkdown : optimizedMarkdown}</pre>
                      : <p className="empty-copy">No optimized copy was returned.</p>}
                  </SectionBlock>
                </div>
              )}

              {activeTab === "page" && (
                <div className="review-section">
                  <StaticPagePreview
                    preview={pagePreview}
                    markdown={generatedMarkdown}
                    onDownload={downloadText}
                    onCelebrate={celebrate}
                  />
                </div>
              )}
            </div>
          </section>
        )}

        <footer className="page-footer">
          <span>Case Study Optimizer</span>
          <span>SEO and GEO review for B2B case studies</span>
        </footer>
      </main>
    </div>
  );
}

export default App;

import { ChangeEvent, FormEvent, KeyboardEvent, ReactNode, useEffect, useMemo, useState } from "react";
import { getSeoScoreBreakdown, SEO_SCORE_CATEGORIES } from "./seoScores";

type AuthStatus = {
  authenticated: boolean;
  authorized: boolean;
  email: string | null;
};

type AnalysisResult = {
  document?: unknown;
  baseline?: unknown;
  analysis?: unknown;
  research?: unknown;
  enhancement?: unknown;
  optimized_case_study?: unknown;
  case_study_page_markdown?: unknown;
  warnings?: unknown;
  errors?: unknown;
  llm_calls?: unknown;
  token_usage?: unknown;
};

type JsonRecord = Record<string, unknown>;
type ReviewTabId = "score" | "keywords" | "assets" | "rewrites" | "optimized" | "page";
type ReviewTab = { id: ReviewTabId; label: string };

const EMPTY_AUTH: AuthStatus = { authenticated: false, authorized: false, email: null };
const ACCEPTED_FILES = ".pdf,.docx,.md,.html,.htm";
const REVIEW_TABS: ReviewTab[] = [
  { id: "score", label: "Checklist & Score" },
  { id: "keywords", label: "Keywords, GEO & Competitors" },
  { id: "assets", label: "SEO Assets & JSON-LD" },
  { id: "rewrites", label: "Before & After Rewrites" },
  { id: "optimized", label: "Optimized Case Study" },
  { id: "page", label: "Static Page Generator" },
];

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
  URL.revokeObjectURL(url);
}

function ContentCard({
  title,
  eyebrow,
  children,
  className = "",
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`content-card ${className}`}>
      <div className="card-heading">
        <div>
          {eyebrow && <span className="eyebrow">{eyebrow}</span>}
          <h2>{title}</h2>
        </div>
      </div>
      {children}
    </section>
  );
}

function ScoreCard({
  label,
  score,
  rationale,
  overall = false,
}: {
  label: string;
  score: number | null;
  rationale?: string | null;
  overall?: boolean;
}) {
  const scoreText = score === null ? "—" : Math.round(score).toString();
  const caption = rationale?.trim()
    || (score === null
      ? "AI assessment unavailable; no static score is substituted."
      : overall
        ? "Model assessment across all five SEO categories."
        : "AI model assessment.");

  return (
    <article className={`score-card ${overall ? "score-card-overall" : ""}`}>
      <span className="score-card-label">{label}</span>
      <strong>{scoreText}<small>/100</small></strong>
      <div
        className="score-track"
        role="progressbar"
        aria-label={`${label}: ${scoreText} out of 100`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={score === null ? undefined : Math.round(score)}
      >
        <span style={{ width: `${score === null ? 0 : Math.max(0, Math.min(100, score))}%` }} />
      </div>
      <span className="score-card-caption">{caption}</span>
    </article>
  );
}

function SeoFinding({ check }: { check: JsonRecord }) {
  const status = textField(check, "status", "warn");
  const statusLabel = status === "pass" ? "Looks good" : status === "fail" ? "Needs attention" : "Could improve";

  return (
    <article className={`finding-card finding-${status}`}>
      <div className="finding-heading">
        <div>
          <h4>{textField(check, "item", "SEO check")}</h4>
          <span className="finding-location">{textField(check, "location", "Document")}</span>
        </div>
        <span className={`finding-status finding-status-${status}`}>{statusLabel}</span>
      </div>
      <p className="finding-action">{textField(check, "action", "Review this part of the document.")}</p>
      <details>
        <summary>See current finding and suggested example</summary>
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
        <ul className="keyword-pills">{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
      ) : <p className="empty-copy">{emptyText}</p>}
    </section>
  );
}

function AssetCard({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  if (!value) return null;
  return (
    <article className={`asset-card ${className}`}>
      <span>{label}</span>
      <p>{value}</p>
    </article>
  );
}

function App() {
  const [auth, setAuth] = useState<AuthStatus>(EMPTY_AUTH);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);
  const [generatePage, setGeneratePage] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [activeTab, setActiveTab] = useState<ReviewTabId>("score");

  const optimizedMarkdown = useMemo(() => toMarkdown(result?.optimized_case_study), [result]);
  const optimizedCopy = asRecord(result?.optimized_case_study);
  const optimizedBodyMarkdown = textField(optimizedCopy, "clean_body_markdown", optimizedMarkdown);
  const generatedMarkdown = useMemo(() => toMarkdown(result?.case_study_page_markdown), [result]);

  async function refreshAuth() {
    setAuthLoading(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/me", { credentials: "same-origin" });
      if (!response.ok) throw new Error("We couldn't check your access right now.");
      const status = (await response.json()) as Partial<AuthStatus>;
      setAuth({
        authenticated: status.authenticated === true,
        authorized: status.authorized === true,
        email: typeof status.email === "string" ? status.email : null,
      });
    } catch (reason) {
      setAuth(EMPTY_AUTH);
      setAuthError(reason instanceof Error ? reason.message : "Unable to check access.");
    } finally {
      setAuthLoading(false);
    }
  }

  useEffect(() => {
    void refreshAuth();
  }, []);

  useEffect(() => {
    if (!auth.authorized) setGeneratePage(false);
  }, [auth.authorized]);

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    setError("");
    setResult(null);
    setAccessDenied(false);
    setActiveTab("score");
  }

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setError("Choose a PDF, DOCX, Markdown, or HTML file to get started.");
      return;
    }
    if (generatePage && !auth.authorized) {
      setGeneratePage(false);
      setError("Your account does not have access to generate case study pages.");
      return;
    }

    setLoading(true);
    setError("");
    setAccessDenied(false);
    setResult(null);
    setActiveTab("score");
    const formData = new FormData();
    formData.append("file", file);
    if (generatePage && auth.authorized) formData.append("generateCaseStudyPage", "true");

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 403) {
          setAccessDenied(true);
          await refreshAuth();
        }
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
        throw new Error(
          stageLabel ? `${stageLabel}: ${message}` : message,
        );
      }
      setResult(payload as AnalysisResult);
      setActiveTab("score");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong while analyzing your file.");
    } finally {
      setLoading(false);
    }
  }

  async function exportDocx() {
    if (!result?.optimized_case_study || !result.enhancement) return;
    setExporting(true);
    setError("");
    try {
      const response = await fetch("/api/export/docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          optimized_case_study: result.optimized_case_study,
          enhancement: result.enhancement,
        }),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(
          (isRecord(detail) && typeof detail.error === "string" && detail.error) ||
          `DOCX export failed (${response.status}).`,
        );
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "optimized-case-study.docx";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to export the DOCX.");
    } finally {
      setExporting(false);
    }
  }

  const baseline = asRecord(result?.baseline);
  const analysis = asRecord(result?.analysis);
  const research = asRecord(result?.research);
  const enhancement = asRecord(result?.enhancement);
  const optimizedResult = asRecord(result?.optimized_case_study);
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
      <header className="topbar">
        <a className="brand" href="/" aria-label="Case Study Optimizer home">
          <span className="brand-mark">CS</span>
          <span>case study<span className="brand-light"> optimizer</span></span>
        </a>
        <div className="account-area">
          {authLoading ? (
            <span className="account-status">Checking access…</span>
          ) : auth.authorized ? (
            <>
              <span className="account-status"><span className="status-dot" /> Authorized{auth.email ? ` · ${auth.email}` : ""}</span>
              <button
                className="text-button"
                type="button"
                onClick={async () => {
                  try {
                    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
                  } finally {
                    await refreshAuth();
                  }
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <a className="button button-outline button-small" href="/api/auth/login">Sign in</a>
          )}
        </div>
      </header>

      <main className="main-content">
        <section className="intro">
          <div className="intro-copy">
            <span className="eyebrow">CONTENT, WITH A CLEARER PURPOSE</span>
            <h1>Make your case study <span>work harder.</span></h1>
            <p>Get a practical SEO and GEO review, thoughtful rewrites, and a polished version ready to share.</p>
          </div>
          <div className="intro-art" aria-hidden="true">
            <div className="art-sun" />
            <div className="art-paper"><i /><i /><i /><b /></div>
            <div className="art-spark">✳</div>
          </div>
        </section>

        <section className="workspace">
          <ContentCard title="Start with your case study" eyebrow="01 · UPLOAD" className="upload-card">
            <p className="card-description">Add a document and we’ll surface the most useful improvements first.</p>
            <form onSubmit={analyze}>
              <label className={`drop-zone ${file ? "has-file" : ""}`}>
                <input
                  type="file"
                  accept={ACCEPTED_FILES}
                  onChange={chooseFile}
                  aria-label="Upload a case study"
                  disabled={loading}
                />
                <span className="upload-icon" aria-hidden="true">↑</span>
                <span className="drop-title">{file ? file.name : "Drop your file here, or browse"}</span>
                <span className="drop-hint">PDF, DOCX, MD, or HTML · One document at a time</span>
              </label>

              {!authLoading && auth.authorized && (
                <label className="generation-option">
                  <input
                    type="checkbox"
                    checked={generatePage}
                    onChange={(event) => setGeneratePage(event.target.checked)}
                    disabled={loading}
                  />
                  <span className="checkmark" aria-hidden="true">✓</span>
                  <span>
                    <strong>Generate Case Study Page</strong>
                    <small>Create an additional, ready-to-publish Markdown page.</small>
                  </span>
                  <span className="access-pill">AUTHORIZED</span>
                </label>
              )}

              {authError && <p className="inline-notice">{authError}</p>}
              <button className="button button-primary analyze-button" type="submit" disabled={loading || authLoading}>
                {loading ? <><span className="spinner" /> Analyzing your story…</> : <>Analyze case study <span aria-hidden="true">→</span></>}
              </button>
            </form>
          </ContentCard>
          <aside className="side-note seo-guide">
            <span className="side-note-icon">✦</span>
            <h3>Include these for a stronger SEO score</h3>
            <p className="seo-guide-intro">Before uploading, check your case study for:</p>
            <ul className="seo-guide-list">
              <li><strong>Meta tags</strong><span>Add “Title:” (50–60 characters) and “Meta Description:” (140–160 characters).</span></li>
              <li><strong>Useful content</strong><span>At least 300 words and two or more verified project metrics.</span></li>
              <li><strong>Clear structure</strong><span>One descriptive H1, at least two section headings, and no skipped heading levels.</span></li>
              <li><strong>Readable writing</strong><span>Aim for Flesch 50+; keep sentences to 25 words or fewer and use three or more paragraphs of at most 120 words each.</span></li>
              <li><strong>Relevant links</strong><span>Add up to three useful internal or external links in supported formats.</span></li>
            </ul>
            <p className="seo-guide-note">Use accurate, source-backed details; don’t add filler just to meet a target. PDF links may not be detected, so use DOCX, HTML, or Markdown when link scoring matters.</p>
          </aside>
        </section>

        {error && <div className="alert alert-error" role="alert"><span>!</span>{error}</div>}
        {accessDenied && (
          <div className="alert alert-warning" role="status">
            <span>⌑</span>
            <div><strong>Page generation was denied.</strong> Your analysis may still be available; check your account access before trying again.</div>
            {!auth.authorized && <a href="/api/auth/login">Sign in</a>}
          </div>
        )}

        {result && (
          <section className="results" aria-live="polite">
            <div className="results-heading">
              <div>
                <span className="eyebrow">02 · YOUR REVIEW</span>
                <h2>Your SEO review</h2>
                <p>Evidence-based scores and clear actions to strengthen your case study.</p>
              </div>
              <div className="download-actions">
                {optimizedMarkdown && (
                  <button
                    className="button button-outline"
                    type="button"
                    onClick={() => downloadText("optimized-case-study.md", optimizedMarkdown, "text/markdown;charset=utf-8")}
                  >
                    Download Markdown <span aria-hidden="true">↓</span>
                  </button>
                )}
                {result.optimized_case_study != null && result.enhancement != null && (
                  <button className="button button-dark" type="button" onClick={exportDocx} disabled={exporting}>
                    {exporting ? "Preparing…" : "Export DOCX"}
                  </button>
                )}
                {auth.authorized && generatedMarkdown && (
                  <button
                    className="button button-accent"
                    type="button"
                    onClick={() => downloadText("case-study-page.md", generatedMarkdown, "text/markdown;charset=utf-8")}
                  >
                    Download page <span aria-hidden="true">↓</span>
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

            <div
              className="review-panel"
              id="review-panel"
              role="tabpanel"
              aria-labelledby={`review-tab-${activeTab}`}
              tabIndex={0}
            >
              {activeTab === "score" && (
                <div className="review-section">
                  <section className="score-section" aria-labelledby="score-section-title">
                    <div className="section-heading">
                      <div>
                        <span className="eyebrow">MODEL-BASED SCORE</span>
                        <h3 id="score-section-title">SEO score breakdown</h3>
                      </div>
                      <p>The model evaluates every extracted SEO check and source signal. Category cards include its evidence-based rationale.</p>
                    </div>
                    <div className="score-grid">
                      <ScoreCard label="Overall SEO Score" score={scoreBreakdown.overall} overall />
                      {scoreBreakdown.categories.map((categoryScore) => (
                        <ScoreCard
                          key={categoryScore.key}
                          label={categoryScore.label}
                          score={categoryScore.score}
                          rationale={categoryScore.rationale}
                        />
                      ))}
                    </div>
                    {scoreBreakdown.overall === null && scoreFallbackReason && (
                      <div className="alert alert-error score-alert" role="status">
                        <span>!</span>
                        AI scoring could not complete: {scoreFallbackReason}
                      </div>
                    )}
                  </section>

                  <section className="checklist-section" aria-labelledby="checklist-title">
                    <div className="section-heading">
                      <div>
                        <span className="eyebrow">WHAT TO KEEP OR IMPROVE</span>
                        <h3 id="checklist-title">SEO checklist</h3>
                      </div>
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
                                <h4>{category.label}</h4>
                                {categoryScore?.score !== null && categoryScore?.score !== undefined && (
                                  <span>{Math.round(categoryScore.score)}/100</span>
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
                  <div className="analysis-grid">
                    <ContentCard title="Keyword opportunities" eyebrow="SEARCH INTENT">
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
                    </ContentCard>

                    <ContentCard title="Research signals" eyebrow="QUERY & SUGGESTIONS">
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
                    </ContentCard>
                  </div>

                  <ContentCard title="Generative search answers" eyebrow="GEO">
                    {overviewQueries.length ? (
                      <div className="geo-answer-list">
                        {overviewQueries.map((query, index) => {
                          const alignment = overviewResults.find((item) => textField(item, "query") === query);
                          const answer = overviewAnswers[index] ?? "";
                          return (
                            <article className="geo-answer" key={`${query}-${index}`}>
                              <div className="geo-answer-heading">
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
                  </ContentCard>

                  <ContentCard title="Competitor headings" eyebrow="CONTENT LANDSCAPE">
                    {competitors.length ? (
                      <div className="competitor-list">
                        {competitors.map((competitor, index) => (
                          <article className="competitor-card" key={`${textField(competitor, "url")}-${index}`}>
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
                  </ContentCard>
                </div>
              )}

              {activeTab === "assets" && (
                <div className="review-section">
                  <ContentCard title="Metadata & page structure" eyebrow="READY-TO-USE SEO ASSETS">
                    <div className="asset-grid">
                      <AssetCard
                        label={`Meta title${textField(enhancement, "meta_title") ? ` · ${textField(enhancement, "meta_title").length} characters` : ""}`}
                        value={textField(enhancement, "meta_title")}
                      />
                      <AssetCard
                        label={`Meta description${textField(enhancement, "meta_description") ? ` · ${textField(enhancement, "meta_description").length} characters` : ""}`}
                        value={textField(enhancement, "meta_description")}
                        className="asset-card-wide"
                      />
                      <AssetCard label="URL slug" value={textField(enhancement, "slug")} />
                      <AssetCard label="Suggested H1" value={textField(enhancement, "h1_suggestion")} />
                    </div>
                    {!textField(enhancement, "meta_title") && !textField(enhancement, "meta_description") && (
                      <p className="empty-copy">No metadata recommendations were returned.</p>
                    )}
                    <KeywordGroup title="Suggested heading outline" items={stringItems(enhancement.outline)} emptyText="No outline was suggested." />
                  </ContentCard>

                  <div className="analysis-grid">
                    <ContentCard title="FAQs & image descriptions" eyebrow="CONTENT ENHANCEMENTS">
                      {recordItems(enhancement.faqs).length ? (
                        <div className="faq-list">
                          {recordItems(enhancement.faqs).map((faq, index) => (
                            <article className="faq-item" key={`${textField(faq, "question")}-${index}`}>
                              <h4>{textField(faq, "question")}</h4>
                              <p>{textField(faq, "answer")}</p>
                            </article>
                          ))}
                        </div>
                      ) : <p className="empty-copy">No FAQ suggestions were returned.</p>}
                      <KeywordGroup title="Image alt text" items={stringItems(enhancement.image_alt_text)} emptyText="No image alt text was suggested." />
                    </ContentCard>

                    <ContentCard title="Links & next step" eyebrow="ON-PAGE ACTIONS">
                      <KeywordGroup title="Internal links" items={stringItems(enhancement.internal_links)} emptyText="No internal links were suggested." />
                      <KeywordGroup title="External links" items={stringItems(enhancement.external_links)} emptyText="No external links were suggested." />
                      <AssetCard label="Call to action" value={textField(enhancement, "cta")} />
                    </ContentCard>
                  </div>

                  {jsonLd && (
                    <ContentCard title="Structured data" eyebrow="JSON-LD">
                      <pre className="code-preview">{jsonLd}</pre>
                    </ContentCard>
                  )}
                </div>
              )}

              {activeTab === "rewrites" && (
                <div className="review-section">
                  <ContentCard title="Recommended content rewrites" eyebrow="BEFORE → AFTER">
                    {rewrites.length ? (
                      <div className="rewrite-list">
                        {rewrites.map((rewrite, index) => (
                          <article className="rewrite-card" key={`${textField(rewrite, "location", textField(rewrite, "section"))}-${index}`}>
                            <div className="rewrite-heading">
                              <div>
                                <span className="eyebrow">{textField(rewrite, "section", "CONTENT")}</span>
                                <h4>{textField(rewrite, "location", "Suggested improvement")}</h4>
                              </div>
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
                  </ContentCard>

                  <div className="analysis-grid">
                    <ContentCard title="Readability review" eyebrow="CLEARER WRITING">
                      <p className="review-summary">{textField(readabilityReview, "summary", "No additional readability summary was returned.")}</p>
                      <KeywordGroup title="What works" items={stringItems(readabilityReview.strengths)} emptyText="No strengths were listed." />
                      <KeywordGroup title="Suggested improvements" items={stringItems(readabilityReview.improvements)} emptyText="No further improvements were listed." />
                    </ContentCard>

                    <ContentCard title="Sentence-level suggestions" eyebrow="DETERMINISTIC CHECKS">
                      {sentenceRewrites.length ? (
                        <div className="sentence-rewrite-list">
                          {sentenceRewrites.map((rewrite, index) => (
                            <article className="sentence-rewrite" key={`${textField(rewrite, "location")}-${index}`}>
                              <span>{textField(rewrite, "location", `Sentence ${index + 1}`)}</span>
                              <p><strong>Before:</strong> {textField(rewrite, "before")}</p>
                              <p><strong>After:</strong> {textField(rewrite, "after")}</p>
                            </article>
                          ))}
                        </div>
                      ) : <p className="empty-copy">No sentence-level rewrite examples were generated.</p>}
                    </ContentCard>
                  </div>
                </div>
              )}

              {activeTab === "optimized" && (
                <div className="review-section">
                  <ContentCard title="Optimized case study" eyebrow="READY TO USE" className="markdown-card">
                    {optimizedBodyMarkdown
                      ? <pre className="markdown-preview">{optimizedBodyMarkdown}</pre>
                      : <p className="empty-copy">No optimized copy was returned.</p>}
                  </ContentCard>
                </div>
              )}

              {activeTab === "page" && (
                <div className="review-section">
                  {generatedMarkdown ? (
                    <ContentCard title="Static case-study page brief" eyebrow="SOURCE-EVIDENCE CHECKED" className="markdown-card">
                      <pre className="markdown-preview">{generatedMarkdown}</pre>
                    </ContentCard>
                  ) : auth.authorized ? (
                    <ContentCard title="Generate a page brief" eyebrow="OPTIONAL">
                      <p className="section-copy">Select “Generate Case Study Page” before analyzing a document to create a source-backed publishing brief.</p>
                    </ContentCard>
                  ) : (
                    <ContentCard title="Page generation is access-restricted" eyebrow="OPTIONAL">
                      <p className="section-copy">Sign in with the authorized Google account to request a case-study page brief.</p>
                      <a href="/api/auth/login" className="button button-outline">Sign in with Google</a>
                    </ContentCard>
                  )}
                </div>
              )}
            </div>
          </section>
        )}
        <footer className="page-footer"><span>Thoughtful optimization for stories worth finding.</span><span>CASE STUDY OPTIMIZER</span></footer>
      </main>
    </div>
  );
}

export default App;

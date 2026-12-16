import { useState } from "react";

export type PagePreviewData = {
  title: string;
  slug: string;
  meta_title: string;
  meta_description: string;
  client: string;
  industry: string;
  role_team: string;
  technologies: string[];
  overview: string;
  overview_secondary: string;
  challenge: string;
  solution: string;
  approach: string;
  before_state: string;
  after_state: string;
  results: string[];
  features: string[];
  delivery_phases: string[];
  listing_summary: string;
  faqs: Array<{ question: string; answer: string }>;
  cta: string;
  fallback_sections: Array<{ heading: string; paragraphs: string[]; bullets: string[] }>;
};

type PreviewStyleId = "coral" | "slate" | "forest";

const PREVIEW_STYLES: Record<
  PreviewStyleId,
  {
    label: string;
    heroTop: string;
    heroBottom: string;
    accent: string;
    accentSoft: string;
    bandWhite: string;
    bandTint: string;
    ctaBtnBg: string;
    ctaBtnInk: string;
  }
> = {
  coral: {
    label: "Terracotta Studio",
    heroTop: "#1a1516",
    heroBottom: "#2a1e1d",
    accent: "#e05a3f",
    accentSoft: "#fdece8",
    bandWhite: "#f8fafc",
    bandTint: "#eef2f6",
    ctaBtnBg: "#e05a3f",
    ctaBtnInk: "#ffffff",
  },
  slate: {
    label: "Calm Slate",
    heroTop: "#14181e",
    heroBottom: "#1f252e",
    accent: "#1f242c",
    accentSoft: "#e3e8ee",
    bandWhite: "#f8fafc",
    bandTint: "#eef2f6",
    ctaBtnBg: "#f8fafc",
    ctaBtnInk: "#0f172a",
  },
  forest: {
    label: "Forest Ink",
    heroTop: "#10221b",
    heroBottom: "#19352a",
    accent: "#15803d",
    accentSoft: "#e6f4ec",
    bandWhite: "#f8fafc",
    bandTint: "#edf3f0",
    ctaBtnBg: "#22c55e",
    ctaBtnInk: "#0a1f15",
  },
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function techBadgeMeta(name: string): { short: string; bg: string; fg: string } {
  const lower = name.toLowerCase();
  if (lower.includes("sql")) return { short: "SQL", bg: "#e7ecef", fg: "#1f242c" };
  if (lower.includes("postgres")) return { short: "PG", bg: "#e7ecef", fg: "#1f242c" };
  if (lower.includes(".net")) return { short: ".NET", bg: "#f3e8ff", fg: "#6b21a8" };
  if (lower === "c#") return { short: "C#", bg: "#f3e8ff", fg: "#6b21a8" };
  if (lower.includes("python")) return { short: "PY", bg: "#fef3c7", fg: "#92400e" };
  if (lower.includes("flask")) return { short: "FL", bg: "#eceff3", fg: "#1f242c" };
  if (lower.includes("gemini")) return { short: "AI", bg: "#fdece8", fg: "#b83b22" };
  if (lower.includes("ocr")) return { short: "OCR", bg: "#eceff3", fg: "#1f242c" };
  if (lower.includes("aws") || lower.includes("sqs")) return { short: "AWS", bg: "#ffedd5", fg: "#c2410c" };
  if (lower.includes("azure")) return { short: "AZ", bg: "#eceff3", fg: "#1f242c" };
  if (lower.includes("react")) return { short: "RE", bg: "#e6f4ec", fg: "#166534" };
  if (lower.includes("javascript") || lower.includes("js")) return { short: "JS", bg: "#fef3c7", fg: "#92400e" };
  if (lower.includes("typescript")) return { short: "TS", bg: "#eceff3", fg: "#1f242c" };
  if (lower.includes("rest") || lower.includes("api")) return { short: "API", bg: "#e7f2ec", fg: "#1f5637" };
  if (lower.includes("etl")) return { short: "ETL", bg: "#fce7f3", fg: "#9d174d" };
  if (lower.includes("ssms")) return { short: "DB", bg: "#eceff3", fg: "#1f242c" };
  if (lower.includes("docker")) return { short: "DK", bg: "#eceff3", fg: "#1f242c" };
  const letters = name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 3).toUpperCase() || "DEV";
  return { short: letters, bg: "#fdece8", fg: "#b83b22" };
}

function shortProjectName(preview: PagePreviewData): string {
  if (preview.client) return preview.client;
  const split = preview.title.split(/\s+[-–|:]\s+/)[0]?.trim();
  if (split && split.length <= 28) return split;
  return preview.title.split(/\s+/).slice(0, 3).join(" ");
}

function buildStandaloneHtml(preview: PagePreviewData, styleId: PreviewStyleId): string {
  const palette = PREVIEW_STYLES[styleId];
  const projectName = shortProjectName(preview);
  const aboutHeading = `ABOUT ${projectName.toUpperCase()}`;
  const heroChips = [
    preview.industry ? `<span class="chip">${escapeHtml(preview.industry)}</span>` : "",
    ...preview.technologies.slice(0, 6).map((tech) => {
      const badge = techBadgeMeta(tech);
      return `<span class="chip"><i class="chip-mark" style="background:${badge.bg};color:${badge.fg}">${escapeHtml(badge.short)}</i>${escapeHtml(tech)}</span>`;
    }),
  ].filter(Boolean).join("");

  const laptopBullets = (preview.features.length ? preview.features : preview.results).slice(0, 3);
  const metaThirdLabel = preview.technologies.length ? "TECHNOLOGIES" : "ROLE / TEAM";
  const metaThirdValue = preview.technologies.length
    ? preview.technologies.slice(0, 4).join(", ")
    : (preview.role_team || "Engineering Team");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(preview.meta_title || preview.title)}</title>
  <meta name="description" content="${escapeHtml(preview.meta_description)}" />
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: ${palette.bandWhite}; line-height: 1.65; }
    .container { width: 100%; max-width: 1360px; margin: 0 auto; padding: 0 32px; }
    .nav { background: #ffffff; border-bottom: 1px solid #d8dfe7; }
    .nav-inner { height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 20px; }
    .nav-brand { font-weight: 800; font-size: 16px; color: #0f172a; display: inline-flex; align-items: center; gap: 8px; }
    .nav-mark { width: 26px; height: 26px; border-radius: 6px; background: ${palette.accent}; color: #ffffff; display: inline-grid; place-items: center; font-size: 13px; }
    .nav-links { display: flex; gap: 22px; color: #47505c; font-size: 13px; font-weight: 500; }
    .btn-primary { display: inline-block; padding: 9px 18px; border-radius: 6px; background: ${palette.accent}; color: #ffffff; font-size: 13px; font-weight: 600; text-decoration: none; }
    .btn-ghost { display: inline-block; padding: 9px 18px; border-radius: 6px; border: 1px solid rgba(248,250,252,.32); color: #f8fafc; font-size: 13px; font-weight: 600; text-decoration: none; }
    .hero { background: linear-gradient(180deg, ${palette.heroTop} 0%, ${palette.heroBottom} 100%); color: #f8fafc; text-align: center; padding: 72px 24px 68px; }
    .breadcrumb { font-size: 11px; letter-spacing: 1.2px; text-transform: uppercase; color: #c4c9d1; margin-bottom: 16px; font-weight: 600; }
    .hero h1 { max-width: 780px; margin: 0 auto 24px; font-size: clamp(28px, 4vw, 44px); line-height: 1.16; font-weight: 800; }
    .chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
    .chip { display: inline-flex; align-items: center; gap: 7px; padding: 7px 13px; border-radius: 6px; background: rgba(248,250,252,.07); border: 1px solid rgba(248,250,252,.16); color: #f1f5f9; font-size: 12px; font-weight: 600; }
    .chip-mark { font-style: normal; padding: 2px 5px; border-radius: 4px; font-size: 10px; font-weight: 800; }
    .band { padding: 64px 0; background: ${palette.bandWhite}; }
    .band-gray { background: ${palette.bandTint}; border-top: 1px solid #d8dfe7; border-bottom: 1px solid #d8dfe7; }
    .band-title { text-align: center; margin: 0 0 18px; font-size: 28px; font-weight: 800; color: #0f172a; letter-spacing: -.4px; }
    .about-intro { max-width: 760px; margin: 0 auto 40px; text-align: center; color: #47505c; font-size: 15px; }
    .about-grid { display: grid; grid-template-columns: 1.05fr 1fr; gap: 40px; align-items: center; }
    .laptop { max-width: 440px; margin: 0 auto; width: 100%; }
    .laptop-screen { border: 10px solid #1f242c; border-radius: 12px 12px 4px 4px; background: #ffffff; padding: 22px 20px; box-shadow: 0 12px 30px rgba(15,23,42,.12); }
    .laptop-base { height: 14px; background: linear-gradient(180deg, #dde3ea, #c4ccd6); border-radius: 0 0 12px 12px; margin: 0 -16px; position: relative; }
    .laptop-base:before { content: ""; position: absolute; left: 50%; transform: translateX(-50%); top: 0; width: 64px; height: 4px; background: #8c96a4; border-radius: 0 0 4px 4px; }
    .screen-title { font-size: 16px; font-weight: 800; color: #0f172a; margin: 0 0 8px; line-height: 1.3; }
    .screen-line { width: 42px; height: 3px; background: ${palette.accent}; border-radius: 2px; margin-bottom: 10px; }
    .screen-copy { font-size: 11.5px; color: #66707d; margin: 0 0 12px; }
    .screen-pills { display: grid; gap: 6px; }
    .screen-pill { padding: 7px 10px; border-radius: 6px; background: #f8fafc; border: 1px solid #d8dfe7; font-size: 11px; color: #333a44; font-weight: 600; }
    .cs-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; margin-top: 28px; }
    .cs-card { background: #ffffff; border: 1px solid #d8dfe7; border-radius: 12px; padding: 28px; box-shadow: 0 2px 10px rgba(15,23,42,.04); }
    .cs-challenge { border-top: 3px solid #dc2626; }
    .cs-solution { border-top: 3px solid #15803d; }
    .cs-icon { width: 38px; height: 38px; border-radius: 8px; display: grid; place-items: center; margin-bottom: 16px; font-weight: 800; font-size: 16px; }
    .cs-challenge .cs-icon { background: #fef2f2; color: #dc2626; }
    .cs-solution .cs-icon { background: #ecfdf5; color: #15803d; }
    .cs-card h3 { margin: 0 0 10px; font-size: 18px; color: #0f172a; }
    .cs-card p { margin: 0; color: #47505c; font-size: 14px; }
    .features-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-top: 28px; }
    .feature-card { display: flex; align-items: flex-start; gap: 12px; padding: 18px; background: #ffffff; border: 1px solid #d8dfe7; border-radius: 10px; font-size: 13.5px; color: #333a44; font-weight: 500; }
    .feature-check { flex: 0 0 22px; height: 22px; border-radius: 50%; background: ${palette.accentSoft}; color: ${palette.accent}; display: grid; place-items: center; font-size: 12px; font-weight: 800; }
    .results-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 16px; margin-top: 28px; }
    .result-card { text-align: center; padding: 24px 18px; background: #ffffff; border: 1px solid #d8dfe7; border-radius: 10px; font-size: 13.5px; color: #0f172a; font-weight: 500; }
    .result-icon { width: 38px; height: 38px; margin: 0 auto 14px; border-radius: 10px; background: ${palette.accentSoft}; color: ${palette.accent}; display: grid; place-items: center; font-weight: 800; }
    .tech-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; margin-top: 28px; }
    .tech-tile { width: 124px; padding: 18px 12px; text-align: center; background: #ffffff; border: 1px solid #d8dfe7; border-radius: 12px; }
    .tech-badge { width: 42px; height: 42px; margin: 0 auto 10px; border-radius: 10px; display: grid; place-items: center; font-size: 12px; font-weight: 800; }
    .tech-tile span { display: block; font-size: 12.5px; font-weight: 600; color: #333a44; }
    .meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
    .meta-card { background: #ffffff; border: 1px solid #d8dfe7; border-radius: 10px; padding: 22px; text-align: center; }
    .meta-card small { display: block; color: #66707d; font-size: 11px; letter-spacing: 1px; font-weight: 700; margin-bottom: 6px; }
    .meta-card strong { color: #0f172a; font-size: 14px; }
    .faq-list { max-width: 780px; margin: 24px auto 0; display: grid; gap: 12px; }
    .faq-item { border: 1px solid #d8dfe7; border-radius: 10px; padding: 16px 20px; background: #ffffff; }
    .faq-item h3 { margin: 0 0 6px; font-size: 15px; color: #0f172a; }
    .faq-item p { margin: 0; font-size: 13.5px; color: #47505c; }
    .cta { background: linear-gradient(180deg, ${palette.heroTop} 0%, ${palette.heroBottom} 100%); color: #f8fafc; text-align: center; padding: 64px 24px; }
    .cta h2 { margin: 0 0 10px; font-size: 30px; font-weight: 800; }
    .cta p { max-width: 600px; margin: 0 auto 24px; color: #cbd2db; font-size: 15px; }
    .cta .btn-primary { background: ${palette.ctaBtnBg}; color: ${palette.ctaBtnInk}; }
    .cta-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 12px; }
    @media (max-width: 760px) { .nav-links { display: none; } .about-grid, .cs-grid, .features-grid, .meta-grid { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <header class="nav">
    <div class="container nav-inner">
      <span class="nav-brand"><span class="nav-mark">${escapeHtml(projectName.charAt(0).toUpperCase() || "C")}</span>${escapeHtml(projectName)}</span>
      <nav class="nav-links"><span>Services</span><span>Company</span><span>Industry</span><span>Resources</span><span>Careers</span></nav>
      <a class="btn-primary" href="#contact">Contact Us</a>
    </div>
  </header>

  <section class="hero">
    <div class="container">
      <div class="breadcrumb">PORTFOLIO / ${escapeHtml(projectName.toUpperCase())}</div>
      <h1>${escapeHtml(preview.title)}</h1>
      ${heroChips ? `<div class="chips">${heroChips}</div>` : ""}
    </div>
  </section>

  <section class="band">
    <div class="container">
      <h2 class="band-title">${escapeHtml(aboutHeading)}</h2>
      ${preview.overview ? `<p class="about-intro">${escapeHtml(preview.overview)}</p>` : ""}
      <div class="about-grid">
        <div class="laptop">
          <div class="laptop-screen">
            <h3 class="screen-title">${escapeHtml(preview.title)}</h3>
            <div class="screen-line"></div>
            <p class="screen-copy">${escapeHtml((preview.listing_summary || preview.overview).slice(0, 140))}</p>
            <div class="screen-pills">
              ${laptopBullets.map((item) => `<div class="screen-pill">${escapeHtml(item)}</div>`).join("")}
            </div>
          </div>
          <div class="laptop-base"></div>
        </div>
        <div>
          <p style="color:#47505c;font-size:15px;">${escapeHtml(preview.overview_secondary || preview.listing_summary || preview.overview)}</p>
        </div>
      </div>
    </div>
  </section>

  ${(preview.challenge || preview.solution) ? `
  <section class="band band-gray">
    <div class="container">
      <h2 class="band-title">Challenge &amp; Solution</h2>
      <div class="cs-grid">
        ${preview.challenge ? `<article class="cs-card cs-challenge"><div class="cs-icon">!</div><h3>The Challenge</h3><p>${escapeHtml(preview.challenge)}</p></article>` : ""}
        ${preview.solution ? `<article class="cs-card cs-solution"><div class="cs-icon">✓</div><h3>Our Solution</h3><p>${escapeHtml(preview.solution)}</p></article>` : ""}
      </div>
    </div>
  </section>` : ""}

  ${preview.features.length ? `
  <section class="band">
    <div class="container">
      <h2 class="band-title">Key Features</h2>
      <div class="features-grid">
        ${preview.features.map((f) => `<div class="feature-card"><span class="feature-check">✓</span><span>${escapeHtml(f)}</span></div>`).join("")}
      </div>
    </div>
  </section>` : ""}

  ${preview.results.length ? `
  <section class="band band-gray">
    <div class="container">
      <h2 class="band-title">Results &amp; Outcomes</h2>
      <div class="results-grid">
        ${preview.results.map((r) => `<div class="result-card"><div class="result-icon">✓</div><div>${escapeHtml(r)}</div></div>`).join("")}
      </div>
    </div>
  </section>` : ""}

  ${preview.technologies.length ? `
  <section class="band">
    <div class="container">
      <h2 class="band-title">Technologies Used</h2>
      <div class="tech-grid">
        ${preview.technologies.map((tech) => {
          const badge = techBadgeMeta(tech);
          return `<div class="tech-tile"><div class="tech-badge" style="background:${badge.bg};color:${badge.fg}">${escapeHtml(badge.short)}</div><span>${escapeHtml(tech)}</span></div>`;
        }).join("")}
      </div>
    </div>
  </section>` : ""}

  <section class="band band-gray">
    <div class="container">
      <div class="meta-grid">
        <div class="meta-card"><small>CLIENT</small><strong>${escapeHtml(projectName)}</strong></div>
        <div class="meta-card"><small>INDUSTRY</small><strong>${escapeHtml(preview.industry || "Enterprise Software")}</strong></div>
        <div class="meta-card"><small>${escapeHtml(metaThirdLabel)}</small><strong>${escapeHtml(metaThirdValue)}</strong></div>
      </div>
    </div>
  </section>

  ${preview.faqs.length ? `
  <section class="band">
    <div class="container">
      <h2 class="band-title">Frequently Asked Questions</h2>
      <div class="faq-list">
        ${preview.faqs.map((faq) => `<div class="faq-item"><h3>${escapeHtml(faq.question)}</h3><p>${escapeHtml(faq.answer)}</p></div>`).join("")}
      </div>
    </div>
  </section>` : ""}

  <section class="cta" id="contact">
    <div class="container">
      <h2>Have a Similar Project?</h2>
      <p>${escapeHtml(preview.cta || "Let's discuss your requirements and build something extraordinary together.")}</p>
      <div class="cta-actions">
        <a class="btn-primary" href="#contact">Start a Conversation</a>
        <a class="btn-ghost" href="#top">View All Projects</a>
      </div>
    </div>
  </section>
</body>
</html>`;
}

function ChallengeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 9V13M12 17H12.01M10.29 3.86L1.82 18A2 2 0 0 0 3.53 21H20.47A2 2 0 0 0 22.18 18L13.71 3.86A2 2 0 0 0 10.29 3.86Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SolutionIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 12L11 14L15 10M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4.5 10.5L8.2 14.2L15.8 6.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StaticPagePreview({
  preview,
  markdown,
  onDownload,
  onCelebrate,
}: {
  preview: PagePreviewData | null;
  markdown: string;
  onDownload: (filename: string, content: string, mime: string) => void;
  onCelebrate?: (message: string) => void;
}) {
  const [viewMode, setViewMode] = useState<"preview" | "markdown">("preview");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [pageStyle, setPageStyle] = useState<PreviewStyleId>("coral");
  const [copied, setCopied] = useState(false);

  async function copyMarkdown() {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard denial
    }
  }

  if (!preview && !markdown) {
    return (
      <section className="surface-box">
        <div className="box-head">
          <h2>Static case study page</h2>
          <p>Enable “Generate static case study page” before running an analysis to build and preview the static page.</p>
        </div>
      </section>
    );
  }

  const slug = preview?.slug || "case-study";
  const projectName = preview ? shortProjectName(preview) : "Project";
  const laptopHighlights = preview
    ? (preview.features.length ? preview.features : preview.results).slice(0, 3)
    : [];
  const metaThirdLabel = preview?.technologies.length ? "TECHNOLOGIES" : "ROLE / TEAM";
  const metaThirdValue = preview?.technologies.length
    ? preview.technologies.slice(0, 4).join(", ")
    : (preview?.role_team || "Engineering Team");

  return (
    <section className="surface-box">
      <div className="box-head box-head-split">
        <div>
          <h2>Static case study page</h2>
          <p>Test different page themes, switch between Desktop and Mobile, or export the standalone HTML file.</p>
        </div>
        <div className="toolbar-actions">
          <div className="view-toggle" role="group" aria-label="Static page view mode">
            <button
              type="button"
              className={`toggle-btn ${viewMode === "preview" ? "active" : ""}`}
              onClick={() => setViewMode("preview")}
            >
              Live Page Preview
            </button>
            <button
              type="button"
              className={`toggle-btn ${viewMode === "markdown" ? "active" : ""}`}
              onClick={() => setViewMode("markdown")}
            >
              Implementation Brief (.md)
            </button>
          </div>
          {viewMode === "preview" && preview && (
            <div className="view-toggle" role="group" aria-label="Preview viewport size">
              <button
                type="button"
                className={`toggle-btn ${viewport === "desktop" ? "active" : ""}`}
                onClick={() => setViewport("desktop")}
              >
                Desktop
              </button>
              <button
                type="button"
                className={`toggle-btn ${viewport === "mobile" ? "active" : ""}`}
                onClick={() => setViewport("mobile")}
              >
                Mobile
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="preview-action-bar">
        <div className="preview-action-left">
          {preview && (
            <button
              type="button"
              className="button button-primary button-small"
              onClick={() => {
                onDownload(`${slug}.html`, buildStandaloneHtml(preview, pageStyle), "text/html;charset=utf-8");
                onCelebrate?.(`Downloaded ${slug}.html styled with ${PREVIEW_STYLES[pageStyle].label}.`);
              }}
            >
              Download Static HTML
            </button>
          )}
          {markdown && (
            <>
              <button type="button" className="button button-outline button-small" onClick={copyMarkdown}>
                {copied ? "Copied Markdown" : "Copy Markdown"}
              </button>
              <button
                type="button"
                className="button button-outline button-small"
                onClick={() => onDownload(`${slug}-page-brief.md`, markdown, "text/markdown;charset=utf-8")}
              >
                Download Brief (.md)
              </button>
            </>
          )}
        </div>

        {viewMode === "preview" && preview && (
          <div className="style-picker" role="group" aria-label="Static page style theme">
            <span className="style-picker-label">Page theme</span>
            {(Object.keys(PREVIEW_STYLES) as PreviewStyleId[]).map((id) => {
              const preset = PREVIEW_STYLES[id];
              return (
                <button
                  key={id}
                  type="button"
                  className={`style-chip ${pageStyle === id ? "active" : ""}`}
                  onClick={() => setPageStyle(id)}
                >
                  <span className="style-chip-swatch" style={{ background: preset.accent }} aria-hidden="true" />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {viewMode === "preview" && preview ? (
        <div className={`browser-stage ${viewport === "mobile" ? "browser-stage-mobile" : ""}`}>
          <div className="browser-chrome">
            <div className="browser-address">https://yoursite.com/case-studies/{preview.slug}</div>
            <span className="browser-meta-tag">{preview.meta_title ? `${preview.meta_title.length} char title` : "Preview"}</span>
          </div>

          <div className={`mm-canvas mm-theme-${pageStyle}`}>
            <header className="mm-nav">
              <div className="mm-nav-brand">
                <span className="mm-nav-mark" aria-hidden="true">{projectName.charAt(0).toUpperCase() || "C"}</span>
                <span>{projectName}</span>
              </div>
              <nav className="mm-nav-links" aria-label="Preview site navigation">
                <span>Services</span>
                <span>Company</span>
                <span>Industry</span>
                <span>Resources</span>
                <span>Careers</span>
              </nav>
              <span className="mm-btn-primary mm-btn-sm">Contact Us</span>
            </header>

            <section className="mm-hero">
              <div className="mm-breadcrumb">PORTFOLIO / {projectName.toUpperCase()}</div>
              <h1>{preview.title}</h1>
              {(preview.industry || preview.technologies.length > 0) && (
                <div className="mm-hero-chips">
                  {preview.industry && <span className="mm-hero-chip">{preview.industry}</span>}
                  {preview.technologies.slice(0, 5).map((tech, idx) => {
                    const badge = techBadgeMeta(tech);
                    return (
                      <span className="mm-hero-chip" key={`${tech}-${idx}`}>
                        <i className="mm-chip-dot" style={{ background: badge.bg, color: badge.fg }}>{badge.short}</i>
                        {tech}
                      </span>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="mm-band mm-band-white">
              <div className="mm-inner">
                <h2 className="mm-band-title">ABOUT {projectName.toUpperCase()}</h2>
                {preview.overview && <p className="mm-about-intro">{preview.overview}</p>}
                <div className="mm-about-grid">
                  <div className="mm-laptop" aria-label="Application showcase mockup">
                    <div className="mm-laptop-lid">
                      <div className="mm-laptop-screen">
                        <div className="mm-screen-topbar">
                          <span className="mm-screen-brand">{projectName}</span>
                          <span className="mm-screen-tag">{preview.industry ? preview.industry.split(/[,/]/)[0].trim() : "Platform"}</span>
                        </div>
                        <h3 className="mm-screen-headline">{preview.title}</h3>
                        <div className="mm-screen-accent" />
                        <p className="mm-screen-copy">
                          {(preview.listing_summary || preview.overview).slice(0, 130)}
                          {(preview.listing_summary || preview.overview).length > 130 ? "…" : ""}
                        </p>
                        {laptopHighlights.length > 0 && (
                          <div className="mm-screen-list">
                            {laptopHighlights.map((item, idx) => (
                              <div className="mm-screen-item" key={idx}>
                                <span className="mm-screen-check"><CheckIcon /></span>
                                <span>{item}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="mm-laptop-base" />
                  </div>

                  <div className="mm-about-copy">
                    <p>{preview.overview_secondary || preview.listing_summary || preview.overview}</p>
                    {preview.role_team && (
                      <div className="mm-role-box">
                        <span>Delivery Role</span>
                        <strong>{preview.role_team}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {(preview.challenge || preview.solution) && (
              <section className="mm-band mm-band-tint">
                <div className="mm-inner">
                  <h2 className="mm-band-title">Challenge &amp; Solution</h2>
                  <div className="mm-cs-grid">
                    {preview.challenge && (
                      <article className="mm-cs-card mm-cs-challenge">
                        <div className="mm-cs-icon mm-cs-icon-challenge"><ChallengeIcon /></div>
                        <h3>The Challenge</h3>
                        <p>{preview.challenge}</p>
                      </article>
                    )}
                    {preview.solution && (
                      <article className="mm-cs-card mm-cs-solution">
                        <div className="mm-cs-icon mm-cs-icon-solution"><SolutionIcon /></div>
                        <h3>Our Solution</h3>
                        <p>{preview.solution}</p>
                      </article>
                    )}
                  </div>
                </div>
              </section>
            )}

            {preview.features.length > 0 && (
              <section className="mm-band mm-band-white">
                <div className="mm-inner">
                  <h2 className="mm-band-title">Key Features</h2>
                  <div className="mm-features-grid">
                    {preview.features.map((feature, idx) => (
                      <div className="mm-feature-card" key={idx}>
                        <span className="mm-feature-icon"><CheckIcon /></span>
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {preview.results.length > 0 && (
              <section className="mm-band mm-band-tint">
                <div className="mm-inner">
                  <h2 className="mm-band-title">Results &amp; Outcomes</h2>
                  <div className="mm-results-grid">
                    {preview.results.map((item, idx) => (
                      <div className="mm-result-card" key={idx}>
                        <div className="mm-result-icon"><CheckIcon /></div>
                        <p>{item}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {preview.technologies.length > 0 && (
              <section className="mm-band mm-band-white">
                <div className="mm-inner">
                  <h2 className="mm-band-title">Technologies Used</h2>
                  <div className="mm-tech-grid">
                    {preview.technologies.map((tech, idx) => {
                      const badge = techBadgeMeta(tech);
                      return (
                        <div className="mm-tech-tile" key={`${tech}-${idx}`}>
                          <div className="mm-tech-badge" style={{ background: badge.bg, color: badge.fg }}>
                            {badge.short}
                          </div>
                          <span>{tech}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            <section className="mm-band mm-band-tint mm-meta-band">
              <div className="mm-inner">
                <div className="mm-meta-grid">
                  <div className="mm-meta-card">
                    <span>CLIENT</span>
                    <strong>{projectName}</strong>
                  </div>
                  <div className="mm-meta-card">
                    <span>INDUSTRY</span>
                    <strong>{preview.industry || "Enterprise Software"}</strong>
                  </div>
                  <div className="mm-meta-card">
                    <span>{metaThirdLabel}</span>
                    <strong>{metaThirdValue}</strong>
                  </div>
                </div>
              </div>
            </section>

            {preview.faqs.length > 0 && (
              <section className="mm-band mm-band-white">
                <div className="mm-inner">
                  <h2 className="mm-band-title">Frequently Asked Questions</h2>
                  <div className="mm-faq-list">
                    {preview.faqs.map((faq, idx) => (
                      <details className="mm-faq-item" key={idx} open={idx === 0}>
                        <summary>{faq.question}</summary>
                        <p>{faq.answer}</p>
                      </details>
                    ))}
                  </div>
                </div>
              </section>
            )}

            <section className="mm-cta">
              <div className="mm-inner">
                <h2>Have a Similar Project?</h2>
                <p>{preview.cta || "Let's discuss your requirements and build something extraordinary together."}</p>
                <div className="mm-cta-actions">
                  <span className="mm-btn-primary">Start a Conversation</span>
                  <span className="mm-btn-ghost">View All Projects</span>
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : (
        <pre className="markdown-preview">{markdown}</pre>
      )}
    </section>
  );
}

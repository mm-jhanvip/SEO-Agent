import { useEffect } from "react";

export type ModuleTabTarget = "score" | "keywords" | "assets" | "rewrites" | "optimized" | "page";

export type ModuleGuideline = {
  id: string;
  name: string;
  swatchVar: string;
  whatItDoes: string;
  howItHelps: string;
  tabTarget?: ModuleTabTarget;
};

export const MODULE_GUIDELINES: ModuleGuideline[] = [
  {
    id: "upload-parser",
    name: "Upload & Document Parser",
    swatchVar: "var(--cat-meta)",
    whatItDoes:
      "Reads PDF, DOCX, Markdown, and HTML case studies while extracting headings, bullet lists, existing metadata, and embedded hyperlinks automatically.",
    howItHelps:
      "Eliminates manual reformatting so you can audit any rough draft or client-approved document in seconds.",
  },
  {
    id: "checklist-score",
    name: "Checklist & Score",
    swatchVar: "var(--cat-meta)",
    whatItDoes:
      "Evaluates your draft across Meta Tags, Content Quality, Content Structure, Readability, and Links with specific pass or improvement findings for each check.",
    howItHelps:
      "Shows exactly which gaps hold back search rankings so your team focuses effort on the highest-impact fixes first.",
    tabTarget: "score",
  },
  {
    id: "keywords-geo",
    name: "Keywords, GEO & Competitors",
    swatchVar: "var(--cat-quality)",
    whatItDoes:
      "Extracts primary, related, and long-tail search terms, builds source-verified AI Overview answer snippets, and compares headings from ranking pages.",
    howItHelps:
      "Aligns your case study with buyer search intent and generative search summaries while highlighting topics competing pages cover.",
    tabTarget: "keywords",
  },
  {
    id: "seo-assets",
    name: "SEO Assets & JSON-LD",
    swatchVar: "var(--cat-structure)",
    whatItDoes:
      "Generates 50–60 character meta titles, 140–160 character meta descriptions, URL slugs, H1/H2 outlines, FAQs, image alt text, link guides, and Article + FAQPage JSON-LD.",
    howItHelps:
      "Provides copy-ready metadata and structured data that improve search click-through rates and rich-result eligibility without extra developer effort.",
    tabTarget: "assets",
  },
  {
    id: "rewrites",
    name: "Before & After Rewrites",
    swatchVar: "var(--cat-readability)",
    whatItDoes:
      "Proposes side-by-side section and sentence rewrites while locking every client name, technology, date, and verified project metric.",
    howItHelps:
      "Improves clarity, scannability, and keyword relevance while keeping factual accuracy completely protected.",
    tabTarget: "rewrites",
  },
  {
    id: "optimized-docx",
    name: "Optimized Case Study & DOCX Export",
    swatchVar: "var(--cat-links)",
    whatItDoes:
      "Assembles a complete updated case study with projected before-and-after scores, shorter sentences and paragraphs, balanced internal and external links, and styled Word (.docx) or Markdown exports.",
    howItHelps:
      "Delivers a ready-to-publish document engineered to score 90+ and saves hours of manual SEO editing and formatting.",
    tabTarget: "optimized",
  },
  {
    id: "static-page",
    name: "Static Page Preview",
    swatchVar: "var(--cat-meta)",
    whatItDoes:
      "Turns your verified case study into an interactive desktop and mobile portfolio landing page with three switchable visual themes and standalone HTML export.",
    howItHelps:
      "Lets stakeholders preview layout, hierarchy, and messaging immediately and publish clean HTML straight to your website or CMS.",
    tabTarget: "page",
  },
];

function GuidelineGrid({
  hasResults,
  onOpenTab,
}: {
  hasResults: boolean;
  onOpenTab?: (tab: ModuleTabTarget) => void;
}) {
  return (
    <div className="guidelines-grid">
      {MODULE_GUIDELINES.map((module) => (
        <article className="guideline-cell" key={module.id}>
          <div className="guideline-cell-head">
            <div className="guideline-title-wrap">
              <span className="guide-swatch" style={{ background: module.swatchVar }} aria-hidden="true" />
              <h3>{module.name}</h3>
            </div>
            {hasResults && module.tabTarget && onOpenTab && (
              <button
                type="button"
                className="guideline-jump-btn"
                onClick={() => onOpenTab(module.tabTarget!)}
              >
                Open tab
              </button>
            )}
          </div>
          <dl className="guideline-points">
            <div>
              <dt>What it does</dt>
              <dd>{module.whatItDoes}</dd>
            </div>
            <div>
              <dt>How it is useful</dt>
              <dd>{module.howItHelps}</dd>
            </div>
          </dl>
        </article>
      ))}
    </div>
  );
}

export function GuidelinesSection({
  hasResults,
  onOpenTab,
}: {
  hasResults: boolean;
  onOpenTab?: (tab: ModuleTabTarget) => void;
}) {
  return (
    <section className="surface-box guidelines-section" aria-labelledby="guidelines-heading">
      <div className="box-head">
        <h2 id="guidelines-heading">Module guidelines</h2>
        <p>A quick overview of every module in Case Study Optimizer, what each one does, and how it helps your publishing workflow.</p>
      </div>
      <GuidelineGrid hasResults={hasResults} onOpenTab={onOpenTab} />
    </section>
  );
}

export function GuidelinesModal({
  open,
  hasResults,
  onClose,
  onOpenTab,
}: {
  open: boolean;
  hasResults: boolean;
  onClose: () => void;
  onOpenTab: (tab: ModuleTabTarget) => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guidelines-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <div>
            <h2 id="guidelines-modal-title">Module guidelines</h2>
            <p>Understand what each module generates and how to use it from draft to published case study.</p>
          </div>
          <button type="button" className="button button-outline button-small" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="modal-body">
          <GuidelineGrid
            hasResults={hasResults}
            onOpenTab={(tab) => {
              onOpenTab(tab);
              onClose();
            }}
          />
        </div>
      </div>
    </div>
  );
}

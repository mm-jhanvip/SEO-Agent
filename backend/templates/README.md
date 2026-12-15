# Backend templates

`CASE_STUDY_PAGE_TEMPLATE.md` defines the sections and review checklist for the static case-study page brief produced by `src/services/caseStudyPage.ts`. It guides developers in applying the generated, evidence-checked content to the separate website; it is not itself a route or page that Express renders.

The page-generation service loads this file when constructing model input and uses its sections when assembling the downloadable Markdown brief. Keep the template aligned with the content fields and validation in that service. The template describes an external Next.js website workflow; the SEO Agent's runtime remains the React/Express app in this repository.

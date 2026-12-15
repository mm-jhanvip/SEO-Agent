# Case Study Static Page Template

Use this guide when turning a case-study PDF or approved source material into a page that follows the existing MagnusMinds website pattern.

> Case-study pages are implemented as static Next.js route files. This Markdown file is a reusable content and implementation template; the website does not automatically convert Markdown files into pages.

## 1. Collect and verify source information

Fill in the details below from the PDF or other approved source. Leave a field out or use a neutral description if the source does not provide it. Do not invent measurements, client claims, dates, technologies, or results.

```text
Page title:
Route slug:
Meta title:
Meta description:
Client:
Industry:
Role / team:
Hero image (existing public path):
Technologies:
Project overview:
Challenge:
Solution / work performed:
Results / outcomes:
Platform capabilities or features:
Approach:
Before state:
After state:
Delivery phases (only if stated in the source):
```

Keep client-sensitive details anonymized when the source requires it. Distinguish measured results from qualitative outcomes, and include units and context for any numbers.

## 2. Create or update the route page

Create `src/app/<route-slug>/page.tsx`. For a nested route, use the matching folder structure, such as `src/app/case-studies/<route-slug>/page.tsx`.

Most case studies use `PortfolioDetailLayout` from `@/components/layout/PortfolioDetailLayout`. It provides the shared page design and sections for the overview, challenge, solution, approach, before/after, features, results, technology stack, project details, and CTA.

## 3. Add the case-study listing card

Add or update one entry in `src/data/caseStudies.ts`. The slug must match the page route. Keep the summary concise and the badges factual.

## 4. Register the route

If the page is new, add its path to the Case Studies section of `src/lib/sitePages.ts` so it is included in the site's route/sitemap data. Do not add a duplicate entry if the route is already registered.

## 5. Final checks

- Confirm the route slug, metadata URL, listing slug, optional `href`, and sitemap path all agree.
- Confirm every image path exists under `public/`.
- Confirm the page uses `PortfolioDetailLayout` unless a custom layout is specifically needed.
- Check that the copy accurately reflects the source and does not imply results that were not supplied.
- Run the project tests and type/lint checks available in that repository.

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

Start from this pattern and replace every placeholder with verified case-study content:

```tsx
import type { Metadata } from "next";
import PortfolioDetailLayout from "@/components/layout/PortfolioDetailLayout";
import { withMarkdownAlternate } from "@/lib/markdownAlternate";

const PAGE_PATH = "/<route-slug>";
const PAGE_TITLE = "<Meta title>";
const PAGE_DESCRIPTION = "<Meta description>";
const IMAGE = "/images/portfolio/<existing-image-file>";

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: withMarkdownAlternate(PAGE_PATH),
  openGraph: {
    type: "website",
    url: PAGE_PATH,
    images: [{ url: IMAGE, width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    images: [IMAGE],
  },
};

export default function Page() {
  return (
    <PortfolioDetailLayout
      title="<Visible page title>"
      client="<Client>"
      industry="<Industry>"
      technologies={["<Technology 1>", "<Technology 2>"]}
      overview="<Project overview>"
      challenge={`<Challenge summary>
● <Additional challenge, if useful>`}
      solution={`<Solution summary>
● <Work performed, if useful>`}
      results={["<Verified result>", "<Verified outcome>"]}
      features={["<Platform capability>", "<Platform capability>"]}
      description2="<Role and project context>"
      image={IMAGE}
      approach={`<Approach summary>
● <Verified approach step>`}
      beforeAfter={{
        before: "<Verified before state>",
        after: "<Verified after state>",
      }}
    />
  );
}
```

### Layout props

Required props are `title`, `client`, `industry`, `technologies`, `overview`, `challenge`, and `solution`.

Use the optional props only when the source supports them:

- `results`: substantiated results or outcomes; avoid unsupported quantitative claims.
- `features`: product or platform capabilities described in the source.
- `description2`: additional project context or the contributor's role.
- `image`: an existing image under `public/`.
- `heroResult`: a short, verified headline result. Omit it if there is no suitable result.
- `approach`: implementation approach, written as paragraphs or `●` / `•` bullet lines.
- `beforeAfter`: supported before and after states.
- `timeline`: project phases and details, only when source material gives them.
- `showTechIcons`: set to `false` if technology badges should not use icons.

The shared layout does not currently have an FAQ prop. Do not expect FAQ content to appear by adding it to this page component. Use a custom page only when the requested design requires sections not supported by the shared layout.

## 3. Add the case-study listing card

Add or update one entry in `src/data/caseStudies.ts`. The slug must match the page route. Keep the summary concise and the badges factual.

```ts
{
  title: "<Listing title>",
  slug: "<route-slug>",
  // Add href only when the route is not /<route-slug>.
  filters: ["net", "sql"],
  industry: "<Industry>",
  image: "/images/portfolio/<existing-image-file>",
  desc: "<Short, source-supported summary>",
  metrics: [
    { label: "<Neutral outcome badge>", dir: "neutral" },
  ],
}
```

Use only technology filters supported by `TechTag` in that file. For a nested route, include `href: "/case-studies/<route-slug>"`. Avoid describing a badge as a metric unless it is backed by a measured result.

## 4. Register the route

If the page is new, add its path to the Case Studies section of `src/lib/sitePages.ts` so it is included in the site's route/sitemap data. Do not add a duplicate entry if the route is already registered.

## 5. Final checks

- Confirm the route slug, metadata URL, listing slug, optional `href`, and sitemap path all agree.
- Confirm every image path exists under `public/`.
- Confirm the page uses `PortfolioDetailLayout` unless a custom layout is specifically needed.
- Check that the copy accurately reflects the source and does not imply results that were not supplied.
- Run the project tests and type/lint checks available in the repository.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { Analysis, CaseStudyPageContent, Enhancement, ParsedDocument, SourcedText } from "../types.js";

const templatePath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "templates", "CASE_STUDY_PAGE_TEMPLATE.md");
export const PAGE_TEMPLATE = readFileSync(templatePath, "utf8");

export const TECH_LOGO_NAMES = new Set(`
asp.net
asp.net core
.net
.net core
c#
mvc
entity framework
ef core
blazor
rest api
openapi
graphql
sql server
sql
t-sql
azure sql
mongodb
ssis
azure data factory
azure
microsoft azure
azure devops
aws
aws ec2
aws lambda
aws s3
aws textract
aws redshift
aws load balancers
ci/cd
github actions
github copilot
git
gitops
react
react.js
react native
angular
vue
vue.js
typescript
javascript
html5
html/css
css
css3
sass
bootstrap
node.js
powershell
ionic
firebase
java
oracle
salesforce
twilio
windows services
windows
dynamics 365
power bi
microsoft fabric
python
flask
ml/ai
power apps
powerapps
power automate
dataverse
sharepoint
excel
ai builder
m365
seo
technical seo
social media
ui/ux
kotlin
jetpack compose
rxjs
ngrx
webassembly
ansible
chef
puppet
terraform
jenkins
docker
kubernetes
k8s
prometheus
grafana
google ads
tailwind
apollo
capacitor
swift
swiftui
xcode
express
pyspark
django
fastapi
pandas
postman
linkedin
canva
figma
android
meta ads
google analytics
analytics
search console
azure logic apps
logic apps
azure functions
function apps
azure sql database
azure sql db
microsoft teams adaptive cards
microsoft teams
teams
claude ai
claude
claude code
anthropic
cursor
openai codex
openai
gpt-4
google antigravity
model context protocol (mcp)
mcp
playwright mcp
playwright
outlook integration
outlook
dax
power query
ssas
ssrs
ssdt
ms sql server
onelake
jquery
postgresql
google gemini
ruby on rails
flutter
elasticsearch
swagger
new relic
redis
redis cache
spacy
jwt
google tag manager
okta sso
okta
paypal
xero
scss
algolia
razer
microsoft dynamics 365
iis server
google captcha
image compression
hangfire
websockets
signalr
rest apis
.net core 8
.net 6.0
asp.net mvc
asp.net mvc core
aspx
razor pages
javascript es6
angular 9
microsoft power automate
microsoft powerapps
azure datastudio
data lakehouse
lakehouse
medallion architecture
delta lake
`.split("\n").map((item) => item.trim().toLowerCase()).filter(Boolean));

const TECH_TAGS: Record<string, string[]> = {
  net: [".net", "asp.net", "dotnet"],
  sql: ["sql", "mysql", "postgresql"],
  msbi: ["power bi", "powerbi", "microsoft fabric", "ssas", "ssrs", "ssis"],
  python: ["python"],
  ai: ["artificial intelligence", "machine learning", "generative ai", " ai "],
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalize(value: string): string {
  return value.replace(/[^\w]+/g, " ").trim().toLowerCase();
}

function verify(value: unknown, source: string): string {
  if (!value || typeof value !== "object") return "";
  const sourced = value as SourcedText;
  const content = text(sourced.text);
  const evidence = text(sourced.source_evidence);
  if (!content || !evidence) return "";
  const normalizedEvidence = normalize(evidence);
  return normalizedEvidence && ` ${normalize(source)} `.includes(` ${normalizedEvidence} `) ? content : "";
}

function verifyList(value: unknown, source: string): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => verify(item, source)).filter(Boolean))];
}

function slugify(value: string): string {
  return value.normalize("NFKD").replace(/[^\x00-\x7F]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80).replace(/-+$/, "") || "case-study";
}

function escapeJson(value: string): string {
  return JSON.stringify(value);
}

function verifiedPage(page: CaseStudyPageContent, source: string) {
  const technologies = verifyList(page.technologies, source);
  const results = verifyList(page.results, source);
  const features = verifyList(page.features, source);
  const deliveryPhases = verifyList(page.delivery_phases, source);
  return {
    client: verify(page.client, source),
    industry: verify(page.industry, source),
    roleTeam: verify(page.role_team, source),
    technologies,
    projectOverview: verify(page.project_overview, source),
    challenge: verify(page.challenge, source),
    solution: verify(page.solution, source),
    results,
    features,
    approach: verify(page.approach, source),
    beforeState: verify(page.before_state, source),
    afterState: verify(page.after_state, source),
    deliveryPhases,
    listingSummary: verify(page.listing_summary, source),
  };
}

function tsxComponent(page: ReturnType<typeof verifiedPage>, pageTitle: string, metaTitle: string, metaDescription: string, slug: string): string {
  const lines = [
    'import type { Metadata } from "next";',
    'import PortfolioDetailLayout from "@/components/layout/PortfolioDetailLayout";',
    'import { withMarkdownAlternate } from "@/lib/markdownAlternate";',
    "",
    `const PAGE_PATH = ${escapeJson(`/${slug}`)};`,
    `const PAGE_TITLE = ${escapeJson(metaTitle)};`,
    `const PAGE_DESCRIPTION = ${escapeJson(metaDescription)};`,
    "",
    "export const metadata: Metadata = {",
    "  title: PAGE_TITLE,",
    "  description: PAGE_DESCRIPTION,",
    "  alternates: withMarkdownAlternate(PAGE_PATH),",
    '  openGraph: { type: "website", url: PAGE_PATH },',
    '  twitter: { card: "summary" },',
    "};",
    "",
    "export default function Page() {",
    "  return (",
    "    <PortfolioDetailLayout",
    `      title={${escapeJson(pageTitle)}}`,
    `      client={${escapeJson(page.client)}}`,
    `      industry={${escapeJson(page.industry)}}`,
    `      technologies={${JSON.stringify(page.technologies)}}`,
    `      overview={${escapeJson(page.projectOverview)}}`,
    `      challenge={${escapeJson(page.challenge)}}`,
    `      solution={${escapeJson(page.solution)}}`,
  ];
  if (page.results.length) lines.push(`      results={${JSON.stringify(page.results)}}`);
  if (page.features.length) lines.push(`      features={${JSON.stringify(page.features)}}`);
  if (page.roleTeam) lines.push(`      description2={${escapeJson(page.roleTeam)}}`);
  if (page.approach) lines.push(`      approach={${escapeJson(page.approach)}}`);
  if (page.beforeState && page.afterState) {
    lines.push("      beforeAfter={{", `        before: ${escapeJson(page.beforeState)},`, `        after: ${escapeJson(page.afterState)},`, "      }}");
  }
  if (page.deliveryPhases.length) {
    lines.push(`      timeline={${JSON.stringify(page.deliveryPhases.map((detail, index) => ({ phase: `Phase ${index + 1}`, detail })))}}`);
  }
  lines.push("    />", "  );", "}");
  return lines.join("\n");
}

export function buildCaseStudyPageMarkdown(document: ParsedDocument, enhancement: Enhancement): string {
  const required = [
    "## 1. Collect and verify source information", "## 2. Create or update the route page",
    "## 3. Add the case-study listing card", "## 4. Register the route", "## 5. Final checks",
  ];
  if (required.some((heading) => !PAGE_TEMPLATE.includes(heading))) {
    throw new Error(`Case-study page template is incomplete: ${templatePath}`);
  }
  const source = document.text;
  const content = verifiedPage(enhancement.case_study_page, source);
  const sourceTitle = document.headings.find((item) => item.level === "h1" && item.text.trim())?.text.trim()
    || document.title.trim()
    || document.filename.replace(/\.[^.]+$/, "");
  const metaTitle = enhancement.meta_title || document.title || sourceTitle;
  const metaDescription = enhancement.meta_description || document.meta_description;
  const slug = slugify(enhancement.slug || document.url_slug || sourceTitle);
  const component = tsxComponent(content, sourceTitle, metaTitle, metaDescription, slug);
  const matchedTech = content.technologies.filter((name) => TECH_LOGO_NAMES.has(name.toLowerCase()));
  const unmatchedTech = content.technologies.filter((name) => !TECH_LOGO_NAMES.has(name.toLowerCase()));
  const terms = ` ${content.technologies.join(" ").toLowerCase()} `;
  const filters = Object.entries(TECH_TAGS)
    .filter(([, aliases]) => aliases.some((alias) => terms.includes(alias)))
    .map(([tag]) => tag);
  const metrics = content.results.slice(0, 2).map((item) => `    { label: ${escapeJson(item.slice(0, 100))}, dir: "neutral" },`);
  if (!metrics.length) metrics.push("    // Add only source-supported outcome badges.");
  const fields: Array<[string, string]> = [
    ["Page title", sourceTitle], ["Route slug", slug], ["Meta title", metaTitle],
    ["Meta description", metaDescription], ["Client", content.client], ["Industry", content.industry],
    ["Role / team", content.roleTeam], ["Hero image (existing public path)", ""],
    ["Technologies", content.technologies.join(", ")], ["Technologies with exact logo keys", matchedTech.join(", ")],
    ["Technologies without exact logo keys (preserved; monogram fallback)", unmatchedTech.join(", ")],
    ["Project overview", content.projectOverview], ["Challenge", content.challenge],
    ["Solution / work performed", content.solution], ["Results / outcomes", content.results.join("; ")],
    ["Platform capabilities or features", content.features.join("; ")], ["Approach", content.approach],
    ["Before state", content.beforeState], ["After state", content.afterState],
    ["Delivery phases (only if stated in the source)", content.deliveryPhases.join("; ")],
  ];
  return [
    `# Static Case Study Page Implementation Brief: ${sourceTitle}`,
    "",
    "> Generated from the uploaded source using the bundled `CASE_STUDY_PAGE_TEMPLATE.md`. Only fields with exact source evidence are populated. Review blank fields before publishing.",
    "",
    "## 1. Collect and verify source information",
    "",
    "```text",
    ...fields.map(([label, value]) => `${label}: ${value}`),
    "```",
    "",
    "Keep client-sensitive details anonymized. Hero images remain blank until an existing public asset is verified.",
    "",
    "## 2. Create or update the route page",
    "",
    `Create \`src/app/${slug}/page.tsx\`. For nested routes, use \`src/app/case-studies/${slug}/page.tsx\` and set the listing \`href\` to \`/case-studies/${slug}\`.`,
    "",
    "```tsx",
    component,
    "```",
    "",
    `Technology logo keys matched: ${matchedTech.join(", ") || "none"}. Other verified names are retained for monogram fallback.`,
    "",
    "## 3. Add the case-study listing card",
    "",
    "Add one entry in `src/data/caseStudies.ts`:",
    "",
    "```ts",
    "{",
    `  title: ${escapeJson(sourceTitle)},`,
    `  slug: ${escapeJson(slug)},`,
    `  filters: ${JSON.stringify(filters)},`,
    `  industry: ${escapeJson(content.industry)},`,
    '  image: "", // Select and verify an existing image under public/.',
    `  desc: ${escapeJson(content.listingSummary)},`,
    "  metrics: [",
    ...metrics,
    "  ],",
    "},",
    "```",
    "",
    "## 4. Register the route",
    "",
    "Add the new route once to the Case Studies section in `src/lib/sitePages.ts`:",
    "",
    "```ts",
    `{ path: ${escapeJson(`/${slug}`)}, priority: 0.8, freq: "monthly", section: "Case Studies" },`,
    "```",
    "",
    "## 5. Final checks",
    "",
    "- [ ] Confirm route, metadata, listing slug, optional href, and sitemap path agree.",
    "- [ ] Confirm image paths exist under `public/`.",
    "- [ ] Verify every populated field against the source and preserve anonymization.",
    "- [ ] Complete blank required fields only from approved source material.",
    "- [ ] Run the website tests and type/lint checks.",
    "",
  ].join("\n");
}

export function emptyPageContent(): CaseStudyPageContent {
  const empty = (): SourcedText => ({ text: "", source_evidence: "" });
  return {
    client: empty(), industry: empty(), role_team: empty(), technologies: [],
    project_overview: empty(), challenge: empty(), solution: empty(), results: [],
    features: [], approach: empty(), before_state: empty(), after_state: empty(),
    delivery_phases: [], listing_summary: empty(),
  };
}

export function pageTemplateForPrompt(): string {
  return PAGE_TEMPLATE;
}

export function isAuthorizedCaseStudyUser(email: string | undefined, verified: boolean): boolean {
  const allowed = process.env.CASE_STUDY_PAGE_EMAIL?.trim().toLowerCase();
  return Boolean(allowed && email && verified && email.trim().toLowerCase() === allowed);
}

export function pageContentForEnhancement(enhancement: Enhancement, requested: boolean): Enhancement {
  return requested ? enhancement : { ...enhancement, case_study_page: emptyPageContent() };
}

export function asPageContent(value: unknown): CaseStudyPageContent {
  if (value && typeof value === "object") return value as CaseStudyPageContent;
  return emptyPageContent();
}

export function asAnalysis(value: unknown): Analysis | null {
  if (value && typeof value === "object") return value as Analysis;
  return null;
}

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

export type CaseStudyPagePreview = {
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

function cleanPlain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function parseBodySections(markdown: string): Array<{ heading: string; paragraphs: string[]; bullets: string[] }> {
  const sections: Array<{ heading: string; paragraphs: string[]; bullets: string[] }> = [];
  let current: { heading: string; paragraphs: string[]; bullets: string[] } | null = null;
  const blocks = markdown.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
      const heading = cleanPlain(lines[0].replace(/^#{1,3}\s+/, ""));
      if (/^#\s+/.test(lines[0])) continue; // skip H1 title
      current = { heading, paragraphs: [], bullets: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      current = { heading: "Overview", paragraphs: [], bullets: [] };
      sections.push(current);
    }
    if (lines.every((line) => /^(?:[-*•])\s+/.test(line))) {
      current.bullets.push(...lines.map((line) => cleanPlain(line.replace(/^(?:[-*•])\s+/, ""))));
    } else {
      const joined = cleanPlain(lines.join(" "));
      if (joined && !/^contents\s*:/i.test(joined)) {
        current.paragraphs.push(joined);
      }
    }
  }
  return sections.filter((s) => s.paragraphs.length || s.bullets.length);
}

function extractLabeledValue(source: string, labels: string[]): string {
  for (const label of labels) {
    const pattern = new RegExp(`(?:^|[\\n•\\-*])\\s*${label}\\s*:\\s*([^\\n;]{2,90})`, "i");
    const match = source.match(pattern);
    if (match?.[1]?.trim()) {
      return cleanPlain(match[1]).replace(/\.$/, "").trim();
    }
  }
  return "";
}

const KNOWN_TECH_DISPLAY: Array<[RegExp, string]> = [
  [/\bGoogle Gemini\b|\bGemini\b/i, "Google Gemini"],
  [/\bFlask\b/i, "Flask"],
  [/\bFastAPI\b/i, "FastAPI"],
  [/\bDjango\b/i, "Django"],
  [/\bOCR\b/, "OCR"],
  [/\bC#/i, "C#"],
  [/\bASP\.NET Core\b/i, "ASP.NET Core"],
  [/\b\.NET Core\b/i, ".NET Core"],
  [/\b\.NET Framework\b/i, ".NET Framework"],
  [/(?:^|[\s,(/])\.NET(?=$|[\s,.)/])/i, ".NET"],
  [/\bMicrosoft SQL Server\b|\bSQL Server\b/i, "SQL Server"],
  [/\bT-SQL\b/i, "T-SQL"],
  [/\bSSMS\b/i, "SSMS"],
  [/\bPostgreSQL\b/i, "PostgreSQL"],
  [/\bMongoDB\b/i, "MongoDB"],
  [/\bRedis\b/i, "Redis"],
  [/\bREST APIs?\b/i, "REST APIs"],
  [/\bGraphQL\b/i, "GraphQL"],
  [/\bAWS S3\b/i, "AWS S3"],
  [/\bAmazon SQS\b|\bAWS SQS\b/i, "Amazon SQS"],
  [/\bAWS Lambda\b/i, "AWS Lambda"],
  [/\bMicrosoft Azure\b|\bAzure\b/i, "Microsoft Azure"],
  [/\bDocker\b/i, "Docker"],
  [/\bKubernetes\b/i, "Kubernetes"],
  [/\bNext\.js\b/i, "Next.js"],
  [/\bReact Native\b/i, "React Native"],
  [/\bReact\b/i, "React"],
  [/\bAngular\b/i, "Angular"],
  [/\bTypeScript\b/i, "TypeScript"],
  [/\bJavaScript\b/i, "JavaScript"],
  [/\bNode\.js\b/i, "Node.js"],
  [/\bPython\b/i, "Python"],
  [/\bPower BI\b/i, "Power BI"],
  [/\bETL\b/, "ETL"],
];

function extractVerifiedTechnologies(source: string): string[] {
  const found: string[] = [];
  for (const [regex, label] of KNOWN_TECH_DISPLAY) {
    if (regex.test(source)) {
      if (label === ".NET" && (found.includes(".NET Framework") || found.includes(".NET Core") || found.includes("ASP.NET Core"))) {
        continue;
      }
      if (label === "React" && found.includes("React Native")) continue;
      found.push(label);
    }
  }
  return found.slice(0, 10);
}

function dedupeStrings(items: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const cleaned = cleanPlain(raw).replace(/\.$/, "").trim();
    if (!cleaned || cleaned.length < 4) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

function extractSectionsNarrative(
  sections: Array<{ heading: string; paragraphs: string[]; bullets: string[] }>,
  metaDescription: string,
) {
  const overviewSecs = sections.filter((s) => /overview|about|summary|introduction|background/i.test(s.heading));
  const challengeSecs = sections.filter((s) => /challenge|problem|pain|issue|bottleneck|cpu|slow/i.test(s.heading));
  const solutionSecs = sections.filter((s) => /solution|approach|implementation|architecture|optimization|role|responsibilit/i.test(s.heading));
  const featureSecs = sections.filter((s) => /capabilit|feature|deliverable|responsibilit|scope|what we built/i.test(s.heading));
  const resultSecs = sections.filter((s) => /result|impact|outcome|benefit|metric|achievement/i.test(s.heading));

  const overviewParas = [
    ...overviewSecs.flatMap((s) => s.paragraphs),
    ...(sections[0]?.paragraphs ?? []),
  ].filter((p) => p.length >= 35 && !/^contents\s*:/i.test(p) && !/^meta\s+/i.test(p));
  const uniqueOverviewParas = [...new Set(overviewParas)];
  const overview = uniqueOverviewParas[0] || metaDescription;
  const overviewSecondary = uniqueOverviewParas[1]
    || sections.find((s) => /role|summary|impact/i.test(s.heading))?.paragraphs[0]
    || "";

  // Extract explicit "The problem:" and "The result:" lines across challenge sections
  const problemStatements: string[] = [];
  const approachStatements: string[] = [];
  const resultStatements: string[] = [];

  for (const sec of sections) {
    for (const para of sec.paragraphs) {
      if (/^the problem\s*:/i.test(para)) {
        problemStatements.push(para.replace(/^the problem\s*:\s*/i, "").trim());
      } else if (/^the result\s*:/i.test(para)) {
        resultStatements.push(para.replace(/^the result\s*:\s*/i, "").trim());
      }
    }
  }

  let challenge = problemStatements.slice(0, 4).join(" ");
  if (!challenge) {
    const rawChallenge = challengeSecs
      .flatMap((s) => s.paragraphs.filter((p) => !/^my approach\s*:/i.test(p) && !/^the result\s*:/i.test(p)))
      .slice(0, 3);
    challenge = rawChallenge.join(" ");
  }

  for (const sec of challengeSecs) {
    if (sec.bullets.length) approachStatements.push(...sec.bullets.slice(0, 2));
  }
  let solution = solutionSecs
    .filter((s) => !/challenge|problem|cpu|slow/i.test(s.heading))
    .flatMap((s) => s.paragraphs.filter((p) => p.length >= 30))
    .slice(0, 2)
    .join(" ");
  if (approachStatements.length) {
    const summarySteps = approachStatements.slice(0, 4).map((s) => s.replace(/\.$/, "")).join(". ") + ".";
    solution = solution ? `${solution} ${summarySteps}` : summarySteps;
  }

  const features = dedupeStrings(
    featureSecs.flatMap((s) => s.bullets).filter((b) => !/^(?:project|industry|my role|main goals)\s*:/i.test(b)),
    6,
  );

  const results = dedupeStrings(
    [
      ...resultSecs.flatMap((s) => s.bullets),
      ...resultStatements,
    ],
    6,
  );

  return { overview, overviewSecondary, challenge, solution, features, results };
}

export function buildCaseStudyPagePreview(
  document: ParsedDocument,
  enhancement: Enhancement,
  cleanBodyMarkdown = "",
): CaseStudyPagePreview {
  const content = verifiedPage(enhancement.case_study_page, document.text);
  const sourceTitle = enhancement.h1_suggestion?.trim()
    || document.headings.find((item) => item.level === "h1" && item.text.trim())?.text.trim()
    || document.title.trim()
    || document.filename.replace(/\.[^.]+$/, "");
  const metaTitle = enhancement.meta_title || document.title || sourceTitle;
  const metaDescription = enhancement.meta_description || document.meta_description || "";
  const slug = slugify(enhancement.slug || document.url_slug || sourceTitle);
  const faqs = enhancement.faqs.filter((item) => item.question.trim() && item.answer.trim());
  const cta = enhancement.cta.trim();
  const rawFallback = parseBodySections(cleanBodyMarkdown || document.text);
  const fallbackSections = rawFallback.filter((sec) => {
    const heading = sec.heading.toLowerCase();
    if (faqs.length && (heading.includes("frequently asked question") || heading === "faq" || heading === "faqs" || sec.heading.endsWith("?"))) {
      return false;
    }
    if (cta && (heading.includes("next steps") || heading.includes("call to action"))) {
      return false;
    }
    return true;
  });

  const extracted = extractSectionsNarrative(fallbackSections, metaDescription);
  const client = content.client || extractLabeledValue(document.text, ["Client", "Project", "Customer", "Company"]);
  const industry = content.industry || extractLabeledValue(document.text, ["Industry", "Sector", "Domain"]);
  const roleTeam = content.roleTeam || extractLabeledValue(document.text, ["My role", "Role", "Team"]);
  const technologies = content.technologies.length ? content.technologies : extractVerifiedTechnologies(document.text);

  return {
    title: sourceTitle,
    slug,
    meta_title: metaTitle,
    meta_description: metaDescription,
    client,
    industry,
    role_team: roleTeam,
    technologies,
    overview: content.projectOverview || extracted.overview,
    overview_secondary: extracted.overviewSecondary && extracted.overviewSecondary !== (content.projectOverview || extracted.overview)
      ? extracted.overviewSecondary
      : "",
    challenge: content.challenge || extracted.challenge,
    solution: content.solution || extracted.solution,
    approach: content.approach,
    before_state: content.beforeState,
    after_state: content.afterState,
    results: content.results.length ? content.results : extracted.results,
    features: content.features.length ? content.features : extracted.features,
    delivery_phases: content.deliveryPhases,
    listing_summary: content.listingSummary || metaDescription,
    faqs,
    cta,
    fallback_sections: fallbackSections,
  };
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

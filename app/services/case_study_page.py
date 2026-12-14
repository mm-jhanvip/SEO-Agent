"""Template-driven static case-study page brief generation."""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any


TEMPLATE_PATH = Path(__file__).resolve().parents[1] / "templates" / "CASE_STUDY_PAGE_TEMPLATE.md"
TECH_LOGO_NAMES = frozenset(
    name
    for name in """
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
""".splitlines()
    if name
)
TECH_TAGS = {
    "net": (".net", "asp.net", "dotnet"),
    "sql": ("sql", "mysql", "postgresql"),
    "msbi": ("power bi", "powerbi", "microsoft fabric", "ssas", "ssrs", "ssis"),
    "python": ("python",),
    "ai": ("artificial intelligence", "machine learning", "generative ai", " ai "),
}


def _text(value: Any) -> str:
    return str(value or "").strip()


def _slug(value: str) -> str:
    ascii_value = (
        unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    )
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_value.lower()).strip("-")
    return slug[:80].rstrip("-") or "case-study"


def _source_normalize(value: str) -> str:
    return re.sub(r"[^\w]+", " ", value).strip().casefold()


def _verified_text(value: Any, source: str) -> str:
    """Return generated copy only when its quoted evidence exists in the source."""
    if not isinstance(value, dict):
        return ""
    text = _text(value.get("text"))
    evidence = _text(value.get("source_evidence"))
    normalized_source = _source_normalize(source)
    normalized_evidence = _source_normalize(evidence)
    if not text or not normalized_evidence:
        return ""
    if f" {normalized_evidence} " not in f" {normalized_source} ":
        return ""
    return text


def _verified_list(values: Any, source: str) -> list[str]:
    if not isinstance(values, list):
        return []
    return list(dict.fromkeys(text for item in values if (text := _verified_text(item, source))))


def _logo_coverage(technologies: list[str]) -> tuple[list[str], list[str]]:
    matched = [
        name for name in technologies if name.strip().casefold() in TECH_LOGO_NAMES
    ]
    unmatched = [
        name for name in technologies if name.strip().casefold() not in TECH_LOGO_NAMES
    ]
    return matched, unmatched


def _js(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def _js_list(values: list[str]) -> str:
    return "[" + ", ".join(_js(value) for value in values) + "]"


def _tsx_component(
    page: dict[str, Any],
    page_title: str,
    meta_title: str,
    meta_description: str,
    slug: str,
) -> str:
    page_path = f"/{slug}"
    lines = [
        'import type { Metadata } from "next";',
        'import PortfolioDetailLayout from "@/components/layout/PortfolioDetailLayout";',
        'import { withMarkdownAlternate } from "@/lib/markdownAlternate";',
        "",
        f"const PAGE_PATH = {_js(page_path)};",
        f"const PAGE_TITLE = {_js(meta_title)};",
        f"const PAGE_DESCRIPTION = {_js(meta_description)};",
        "",
        "export const metadata: Metadata = {",
        "  title: PAGE_TITLE,",
        "  description: PAGE_DESCRIPTION,",
        "  alternates: withMarkdownAlternate(PAGE_PATH),",
        "  openGraph: { type: \"website\", url: PAGE_PATH },",
        "  twitter: { card: \"summary\" },",
        "};",
        "",
        "export default function Page() {",
        "  return (",
        "    <PortfolioDetailLayout",
        f"      title={{{_js(page_title)}}}",
        f"      client={{{_js(page['client'])}}}",
        f"      industry={{{_js(page['industry'])}}}",
        f"      technologies={{{_js_list(page['technologies'])}}}",
        f"      overview={{{_js(page['project_overview'])}}}",
        f"      challenge={{{_js(page['challenge'])}}}",
        f"      solution={{{_js(page['solution'])}}}",
    ]
    if page["results"]:
        lines.append(f"      results={{{_js_list(page['results'])}}}")
    if page["features"]:
        lines.append(f"      features={{{_js_list(page['features'])}}}")
    if page["role_team"]:
        lines.append(f"      description2={{{_js(page['role_team'])}}}")
    if page["hero_image"]:
        lines.append(f"      image={{{_js(page['hero_image'])}}}")
    if page["approach"]:
        lines.append(f"      approach={{{_js(page['approach'])}}}")
    if page["before_state"] and page["after_state"]:
        lines.extend(
            [
                "      beforeAfter={{",
                f"        before: {_js(page['before_state'])},",
                f"        after: {_js(page['after_state'])},",
                "      }}",
            ]
        )
    if page["delivery_phases"]:
        timeline = [
            {"phase": f"Phase {index}", "detail": detail}
            for index, detail in enumerate(page["delivery_phases"], start=1)
        ]
        lines.append(f"      timeline={{{json.dumps(timeline, ensure_ascii=False)}}}")
    lines.extend(["    />", "  );", "}"])
    return "\n".join(lines)


def _listing_filters(technologies: list[str]) -> list[str]:
    terms = f" {' '.join(technologies).lower()} "
    return [
        tag
        for tag, aliases in TECH_TAGS.items()
        if any(alias in terms for alias in aliases)
    ]


def _source_fields(
    page: dict[str, Any],
    page_title: str,
    slug: str,
    meta_title: str,
    meta_description: str,
) -> str:
    logo_matches, no_logo_match = _logo_coverage(page["technologies"])
    fields = [
        ("Page title", page_title),
        ("Route slug", slug),
        ("Meta title", meta_title),
        ("Meta description", meta_description),
        ("Client", page["client"]),
        ("Industry", page["industry"]),
        ("Role / team", page["role_team"]),
        ("Hero image (existing public path)", page["hero_image"]),
        ("Technologies", ", ".join(page["technologies"])),
        ("Technologies with exact logo keys", ", ".join(logo_matches)),
        (
            "Technologies without exact logo keys (preserved; monogram fallback)",
            ", ".join(no_logo_match),
        ),
        ("Project overview", page["project_overview"]),
        ("Challenge", page["challenge"]),
        ("Solution / work performed", page["solution"]),
        ("Results / outcomes", "; ".join(page["results"])),
        ("Platform capabilities or features", "; ".join(page["features"])),
        ("Approach", page["approach"]),
        ("Before state", page["before_state"]),
        ("After state", page["after_state"]),
        ("Delivery phases (only if stated in the source)", "; ".join(page["delivery_phases"])),
    ]
    return "\n".join(f"{label}: {value}" for label, value in fields)


def build_case_study_page_markdown(
    document: dict[str, Any],
    enhancement: dict[str, Any],
) -> str:
    """Build a developer-ready Markdown brief using the bundled page template."""
    template = TEMPLATE_PATH.read_text(encoding="utf-8")
    if not all(
        heading in template
        for heading in (
            "## 1. Collect and verify source information",
            "## 2. Create or update the route page",
            "## 3. Add the case-study listing card",
            "## 4. Register the route",
            "## 5. Final checks",
        )
    ):
        raise ValueError(f"Case-study page template is incomplete: {TEMPLATE_PATH}")

    source = _text(document.get("text"))
    source_title = next(
        (
            _text(item.get("text"))
            for item in document.get("headings", [])
            if item.get("level") == "h1" and _text(item.get("text"))
        ),
        _text(document.get("title")) or Path(document.get("filename", "case-study")).stem,
    )
    content = enhancement.get("case_study_page", {})
    if not isinstance(content, dict):
        content = {}
    page = {
        "client": _verified_text(content.get("client"), source),
        "industry": _verified_text(content.get("industry"), source),
        "role_team": _verified_text(content.get("role_team"), source),
        "hero_image": "",
        "technologies": _verified_list(content.get("technologies"), source),
        "project_overview": _verified_text(content.get("project_overview"), source),
        "challenge": _verified_text(content.get("challenge"), source),
        "solution": _verified_text(content.get("solution"), source),
        "results": _verified_list(content.get("results"), source),
        "features": _verified_list(content.get("features"), source),
        "approach": _verified_text(content.get("approach"), source),
        "before_state": _verified_text(content.get("before_state"), source),
        "after_state": _verified_text(content.get("after_state"), source),
        "delivery_phases": _verified_list(content.get("delivery_phases"), source),
        "listing_summary": _verified_text(content.get("listing_summary"), source),
    }

    meta_title = _text(enhancement.get("meta_title")) or _text(document.get("title")) or source_title
    meta_description = _text(enhancement.get("meta_description")) or _text(document.get("meta_description"))
    slug = _slug(_text(enhancement.get("slug")) or _text(document.get("url_slug")) or source_title)
    page_title = source_title
    component = _tsx_component(page, page_title, meta_title, meta_description, slug)
    filters = _listing_filters(page["technologies"])
    metrics = [
        f'    {{ label: {_js(item[:100])}, dir: "neutral" }},'
        for item in page["results"][:2]
    ]
    if not metrics:
        metrics = ['    // Add only source-supported outcome badges.']
    listing = "\n".join(
        [
            "{",
            f"  title: {_js(page_title)},",
            f"  slug: {_js(slug)},",
            f"  filters: {_js_list(filters)},",
            f"  industry: {_js(page['industry'])},",
            '  image: "", // Select and verify an existing image under public/.',
            f"  desc: {_js(page['listing_summary'])},",
            "  metrics: [",
            *metrics,
            "  ],",
            "},",
        ]
    )

    output = [
        f"# Static Case Study Page Implementation Brief: {page_title}",
        "",
        "> Generated from the uploaded source using the bundled `CASE_STUDY_PAGE_TEMPLATE.md`. "
        "Only content with source evidence is populated. Verify all blank fields and implementation paths before publishing.",
        "",
        "## 1. Collect and verify source information",
        "",
        "```text",
        _source_fields(page, page_title, slug, meta_title, meta_description),
        "```",
        "",
        "Client-sensitive details should remain anonymized as they appear in the source. "
        "Hero image is left blank because the source document does not establish that an asset exists under `public/`.",
        "",
        "## 2. Create or update the route page",
        "",
        f"Create `src/app/{slug}/page.tsx`. For a nested route, use the matching folder structure, "
        f"for example `src/app/case-studies/{slug}/page.tsx` and set `href` to `/case-studies/{slug}`.",
        "Use the shared `PortfolioDetailLayout`; blank values must be completed from approved source material before publishing.",
        "",
        "```tsx",
        component,
        "```",
        "",
        "Technology names matching the supplied logo-key catalog resolve to their exact website logos (case-insensitive). "
        "Other source-verified names are retained and use the website's monogram fallback.",
        "",
        "The layout does not accept an FAQ prop. Use a custom page only if the approved design requires additional sections.",
        "",
        "## 3. Add the case-study listing card",
        "",
        "Add or update one entry in `src/data/caseStudies.ts`. The `TechTag` filters below are mapped only from recognized source technologies. Verify the image path under `public/` before replacing the blank image value.",
        "",
        "```ts",
        listing,
        "```",
        "",
        "## 4. Register the route",
        "",
        "If this is a new page, add its route once to the Case Studies section in `src/lib/sitePages.ts`; do not duplicate an existing route.",
        "",
        "```ts",
        f'{{ path: "/{slug}", priority: 0.8, freq: "monthly", section: "Case Studies" }},',
        "```",
        "",
        "## 5. Final checks",
        "",
        "- [ ] Confirm the route slug, metadata URL, listing slug, optional `href`, and sitemap path all agree.",
        "- [ ] Confirm every image path exists under `public/`; select a verified hero/listing asset.",
        "- [ ] Confirm the page uses `PortfolioDetailLayout` unless a custom layout is specifically needed.",
        "- [ ] Review each populated field against source evidence; retain anonymization and remove unsupported claims.",
        "- [ ] Confirm no missing source details were guessed; complete blank required props only with approved information.",
        "- [ ] Run the website project tests and type/lint checks available in that repository.",
        "",
    ]
    return "\n".join(output)

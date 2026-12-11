"""Free keyword suggestions and competitor heading research."""

from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)
SUGGEST_URL = "https://suggestqueries.google.com/complete/search"
USER_AGENT = (
    "Mozilla/5.0 (compatible; SEOAgent/1.0; +https://github.com/seo-agent)"
)
SKIPPED_EXTENSIONS = {".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".xml"}
TITLE_STOPWORDS = {
    "a", "an", "and", "case", "for", "from", "how", "in", "of", "on", "study",
    "the", "to", "using", "with", "by", "successful", "success", "story",
    "seo", "optimized", "optimised", "pdf", "docx", "html", "md", "draft",
    "final", "v1", "v2", "technical", "enterprise", "platform", "software",
}
OUTCOME_TERMS = {
    "benefit", "benefits", "conversion", "conversions", "cost", "costs",
    "efficiency", "engagement", "faster", "growth", "improve", "improved",
    "improvement", "increase", "increased", "lead", "leads", "performance",
    "productivity", "reduction", "reduce", "reduced", "retention", "revenue",
    "roi", "sale", "sales", "savings", "scale", "scaling", "traffic",
}
TECHNOLOGY_TERMS = (
    "generative ai", "machine learning", "google cloud", "amazon web services",
    "sql server", "t-sql", ".net", "c#", "salesforce", "shopify", "hubspot",
    "kubernetes", "snowflake", "databricks", "ollama", "gemini", "aws",
    "azure", "gcp", "ai", "api", "crm", "erp", "saas", "cloud",
    "analytics", "automation", "data", "technology", "service",
)


def _host(url: str) -> str:
    return urlparse(url).hostname or "source"


def _request_failure(url: str, exc: Exception, source: str) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
        if status in {401, 403} and source == "Competitor page":
            return (
                f"{source} at {_host(url)} blocked automated access (HTTP {status}); "
                "skipped."
            )
        return f"{source} at {_host(url)} returned HTTP {status}; skipped."
    if isinstance(exc, httpx.TimeoutException):
        return f"{source} at {_host(url)} timed out; skipped."
    return f"{source} at {_host(url)} could not be fetched; skipped."


def clean_filename_topic(filename: str) -> str:
    """Strip file extension and SEO/draft suffixes from a filename."""
    stem = Path(filename).stem
    cleaned = re.sub(
        r"[-_ ]*(?:seo[-_ ]*optimiz\w*|case[-_ ]*study|draft|final|v\d+)+",
        " ",
        stem,
        flags=re.IGNORECASE,
    )
    cleaned = cleaned.replace("_", " ").replace("-", " ")
    return re.sub(r"\s+", " ", cleaned).strip()


def extract_title_terms(title: str, filename: str = "") -> dict[str, Any]:
    """Derive topic, technology/service, and outcome terms from a case-study title."""
    clean_title = re.sub(r"\s+", " ", title or "").strip()
    source = clean_title if clean_title else clean_filename_topic(filename)
    words = re.findall(r"[A-Za-z0-9][A-Za-z0-9.+#'-]*", source.lower())
    core = list(
        dict.fromkeys(
            word for word in words if word not in TITLE_STOPWORDS and not word.isdigit()
        )
    )
    if not core:
        return {
            "core_topic": "",
            "technology_service": "",
            "outcome": "",
            "title_core_terms": [],
        }

    source_lower = source.lower()
    technology = next(
        (term for term in TECHNOLOGY_TERMS if re.search(rf"(?<!\w){re.escape(term)}(?!\w)", source_lower)),
        "",
    )
    if not technology:
        technology = " ".join(core[: min(2, len(core))])
    outcomes = [word for word in core if word in OUTCOME_TERMS]
    topic_words = [word for word in core if word not in OUTCOME_TERMS]
    topic = " ".join(topic_words[:5] or core[:5])
    title_core_terms = list(
        dict.fromkeys(
            [phrase for phrase in (topic, technology, " ".join(outcomes[:3])) if phrase]
            + core[:8]
        )
    )
    return {
        "core_topic": topic,
        "technology_service": technology,
        "outcome": " ".join(outcomes[:3]),
        "title_core_terms": title_core_terms[:12],
    }


def title_trigger_queries(title: str, filename: str = "") -> list[str]:
    """Build at most eight conversational and comparison Autocomplete queries."""
    terms = extract_title_terms(title, filename)
    topic = terms["core_topic"]
    technology = terms["technology_service"] or topic
    if not topic:
        return []
    queries = [
        f"how to {topic}",
        f"what is {topic}",
        f"best way to use {technology}",
        f"why use {technology}"
        + (f" for {terms['outcome']}" if terms["outcome"] else ""),
        f"{topic} architecture",
        f"{topic} implementation",
        f"{technology} vs alternatives",
        f"{topic} benefits",
    ]
    return list(dict.fromkeys(re.sub(r"\s+", " ", query).strip() for query in queries))[:8]


def google_suggestions(
    query: str, limit: int = 10, client: httpx.Client | None = None
) -> tuple[list[str], str | None]:
    if not query.strip():
        return [], None
    try:
        requester = client.get if client is not None else httpx.get
        kwargs: dict[str, Any] = {
            "params": {"client": "firefox", "q": query, "hl": "en"},
        }
        if client is None:
            kwargs["timeout"] = 5.0
            kwargs["headers"] = {"User-Agent": USER_AGENT}
        response = requester(SUGGEST_URL, **kwargs)
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, list) or len(payload) < 2:
            return [], "Google Suggest returned an unexpected response."
        values = payload[1] if isinstance(payload[1], list) else []
        return [str(value) for value in values[:limit]], None
    except (httpx.HTTPError, ValueError) as exc:
        warning = _request_failure(SUGGEST_URL, exc, "Google Suggest")
        logger.warning("%s", warning)
        return [], warning


def _competitor_headings(
    url: str, client: httpx.Client | None = None
) -> dict[str, Any] | None:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return None
    if Path(parsed.path.lower()).suffix in SKIPPED_EXTENSIONS:
        return None
    if client is not None:
        response = client.get(url, timeout=8.0)
    else:
        response = httpx.get(
            url,
            timeout=8.0,
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        )
    response.raise_for_status()
    content_type = response.headers.get("content-type", "").lower()
    if content_type and "html" not in content_type:
        return None

    soup = BeautifulSoup(response.text, "html.parser")
    for boilerplate in soup(["nav", "header", "footer", "aside", "script", "style"]):
        boilerplate.decompose()

    headings: list[dict[str, str]] = []
    for element in soup.find_all(["h1", "h2", "h3"]):
        value = element.get_text(" ", strip=True)
        if value and len(value) >= 3:
            headings.append({"level": element.name.lower(), "text": value[:200]})
        if len(headings) >= 15:
            break
    if not headings:
        return None
    return {"url": url, "headings": headings}


def research(
    query: str, max_competitors: int = 3, filename: str = ""
) -> dict[str, Any]:
    """Fetch title-driven Autocomplete signals and up to three competitor outlines."""
    effective_title = query.strip() or clean_filename_topic(filename)
    terms = extract_title_terms(effective_title, filename)
    trigger_queries = title_trigger_queries(effective_title, filename)
    result: dict[str, Any] = {
        "title": effective_title,
        "title_terms": terms,
        "title_trigger_queries": trigger_queries,
        "autocomplete_suggestions": [],
        "suggestions": [],
        "competitors": [],
        "warnings": [],
    }
    with httpx.Client(
        timeout=5.0,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT},
    ) as client:
        if trigger_queries:
            with ThreadPoolExecutor(max_workers=min(8, len(trigger_queries))) as pool:
                suggestion_results = list(
                    pool.map(
                        lambda trigger: google_suggestions(
                            trigger, limit=5, client=client
                        ),
                        trigger_queries,
                    )
                )
            for suggestions, error in suggestion_results:
                result["autocomplete_suggestions"].extend(suggestions)
                if error:
                    result["warnings"].append(error)
            result["autocomplete_suggestions"] = list(
                dict.fromkeys(result["autocomplete_suggestions"])
            )[:20]
            result["suggestions"] = result["autocomplete_suggestions"]

        try:
            from duckduckgo_search import DDGS

            search_results = DDGS().text(
                terms["core_topic"] or effective_title,
                max_results=max_competitors + 3,
            )
            for item in search_results or []:
                url = str(item.get("href") or item.get("url") or "")
                if not url:
                    continue
                try:
                    competitor = _competitor_headings(url, client=client)
                    if competitor:
                        result["competitors"].append(competitor)
                except httpx.HTTPError as exc:
                    warning = _request_failure(url, exc, "Competitor page")
                    logger.warning("%s", warning)
                    result["warnings"].append(warning)
                except Exception:
                    warning = (
                        f"Competitor page at {_host(url)} could not be processed; skipped."
                    )
                    logger.warning("%s", warning)
                    result["warnings"].append(warning)
                if len(result["competitors"]) >= max_competitors:
                    break
        except Exception as exc:
            warning = (
                "DuckDuckGo research timed out; keyword and on-page analysis will continue."
                if isinstance(exc, TimeoutError)
                else f"DuckDuckGo research unavailable ({type(exc).__name__}); "
                "keyword and on-page analysis will continue."
            )
            logger.warning("%s", warning)
            result["warnings"].append(warning)

    result["warnings"] = list(dict.fromkeys(result["warnings"]))
    return result
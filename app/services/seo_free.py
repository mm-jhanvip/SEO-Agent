"""Free keyword suggestions and competitor heading research."""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)
SUGGEST_URL = "https://suggestqueries.google.com/complete/search"
USER_AGENT = "SEOAgent/1.0 (public case-study heading research)"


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


def google_suggestions(query: str, limit: int = 10) -> tuple[list[str], str | None]:
    if not query.strip():
        return [], None
    try:
        response = httpx.get(
            SUGGEST_URL,
            params={"client": "firefox", "q": query, "hl": "en"},
            timeout=8.0,
            headers={"User-Agent": USER_AGENT},
        )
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


def _competitor_headings(url: str) -> dict[str, Any] | None:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return None
    response = httpx.get(
        url,
        timeout=8.0,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT},
    )
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    headings = []
    for level in ("h1", "h2", "h3"):
        for element in soup.find_all(level):
            value = element.get_text(" ", strip=True)
            if value:
                headings.append({"level": level, "text": value[:200]})
            if len(headings) >= 15:
                break
    return {"url": url, "headings": headings}


def research(query: str, max_competitors: int = 3) -> dict[str, Any]:
    """Fetch suggestions and up to three public search-result heading lists."""
    suggestions, error = google_suggestions(query)
    result: dict[str, Any] = {
        "suggestions": suggestions,
        "competitors": [],
        "warnings": [error] if error else [],
    }
    if not query.strip():
        return result
    try:
        from duckduckgo_search import DDGS

        search_results = DDGS().text(query, max_results=max_competitors)
        for item in search_results or []:
            url = str(item.get("href") or item.get("url") or "")
            if not url:
                continue
            try:
                competitor = _competitor_headings(url)
                if competitor:
                    result["competitors"].append(competitor)
            except httpx.HTTPError as exc:
                warning = _request_failure(url, exc, "Competitor page")
                logger.warning("%s", warning)
                result["warnings"].append(warning)
            except Exception:
                warning = f"Competitor page at {_host(url)} could not be processed; skipped."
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

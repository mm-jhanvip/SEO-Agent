"""Workflow nodes; exactly one invocation per LLM node."""

from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from dotenv import load_dotenv

from app.prompts import ANALYZE_SYSTEM, ENHANCE_SYSTEM
from app.schemas import Analysis, Enhancement
from app.services.parser import candidate_facts, parse_document, slice_for_llm
from app.services.scorer import check_seo, fallback_seo_elements
from app.services.seo_free import research

logger = logging.getLogger(__name__)


def _streamlit_secret(name: str) -> str:
    from streamlit import secrets
    from streamlit.errors import StreamlitSecretNotFoundError

    try:
        return str(secrets.get(name, "")).strip()
    except StreamlitSecretNotFoundError:
        return ""


def _setting(name: str, default: str = "") -> str:
    return _streamlit_secret(name) or os.getenv(name, "").strip() or default


def _competitor_heading_lists(state: dict[str, Any]) -> list[list[dict[str, str]]]:
    return [
        [
            heading
            for heading in competitor.get("headings", [])
            if heading.get("level") in {"h1", "h2", "h3"}
        ][:15]
        for competitor in state.get("research", {}).get("competitors", [])[:3]
    ]


def _sitemap_link_suggestions(analysis: dict[str, Any]) -> list[str]:
    sitemap = Path(__file__).resolve().parents[2] / "data" / "sitemap_urls.txt"
    if not sitemap.is_file():
        return []
    urls = []
    try:
        lines = sitemap.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        logger.warning("Could not read sitemap URL list: %s", exc)
        return []
    for line in lines:
        url = line.strip()
        if url and not url.startswith("#") and urlparse(url).scheme in {"http", "https"}:
            urls.append(url)
    keywords = (
        analysis.get("primary_keywords", [])
        + analysis.get("secondary_keywords", [])
    )
    ranked = []
    for url in urls:
        url_words = set(re.findall(r"[a-z0-9]+", urlparse(url).path.lower()))
        matched = next(
            (
                str(keyword)
                for keyword in keywords
                if set(re.findall(r"[a-z0-9]+", str(keyword).lower())) & url_words
            ),
            "",
        )
        ranked.append((bool(matched), matched, url))
    ranked.sort(key=lambda item: not item[0])
    return [
        f"{url} - relevant to {keyword}" if keyword else url
        for _, keyword, url in ranked[:5]
    ]


def ingest_node(state: dict[str, Any]) -> dict[str, Any]:
    try:
        document = parse_document(state["filename"], state["file_bytes"])
        baseline = check_seo(document)
        return {
            "document": document,
            "baseline": baseline,
            "warnings": list(state.get("warnings", [])),
            "errors": list(state.get("errors", [])),
            "llm_calls": 0,
        }
    except Exception as exc:
        logger.exception("Document ingestion failed")
        return {
            "errors": list(state.get("errors", [])) + [f"Document ingestion failed: {exc}"],
            "status": "error",
            "llm_calls": 0,
        }


def research_node(state: dict[str, Any]) -> dict[str, Any]:
    if not state.get("document"):
        return {"research": {"suggestions": [], "competitors": [], "warnings": []}}
    document = state["document"]
    query = next(
        (heading["text"] for heading in document["headings"] if heading["level"] == "h1"),
        document.get("title") or document["filename"],
    )
    result = research(query, filename=document.get("filename", ""))
    return {
        "research": result,
        "warnings": list(state.get("warnings", [])) + result.get("warnings", []),
    }


def _get_llm():
    project_root = Path(__file__).resolve().parents[2]
    load_dotenv(project_root / ".env")
    provider = _setting("LLM_PROVIDER", "gemini").lower()
    if provider == "ollama":
        from langchain_ollama import ChatOllama

        return ChatOllama(
            model=_setting("OLLAMA_MODEL", "qwen2.5:7b"),
            temperature=0,
        )
    if provider == "gemini":
        from langchain_google_genai import ChatGoogleGenerativeAI

        api_key = _setting("GEMINI_API_KEY") or _setting("GOOGLE_API_KEY")
        if not api_key:
            raise ValueError(
                "Set GEMINI_API_KEY or GOOGLE_API_KEY in the project .env file."
            )
        return ChatGoogleGenerativeAI(
            model=_setting("GEMINI_MODEL", "gemini-2.5-flash"),
            api_key=api_key,
            vertexai=False,
            max_retries=0,
        )
    raise ValueError("LLM_PROVIDER must be either 'ollama' or 'gemini'.")


def _invoke_schema(schema: type, system_prompt: str, payload: dict[str, Any]):
    llm = _get_llm().with_structured_output(
        schema,
        method="json_schema",
        include_raw=False,
    )
    compact_payload = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return llm.invoke([("system", system_prompt), ("human", compact_payload)])


def _normalized_text(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().casefold()


def _validate_ai_overview_answers(
    analysis: dict[str, Any], source_text: str
) -> None:
    """Keep only answer snippets with relevant queries and verifiable source evidence."""
    geo = analysis.setdefault("ai_overview_keywords", {})
    queries = geo.get("ai_overview_queries", [])
    snippets = geo.get("direct_answer_snippets", [])
    checks = {
        _normalized_text(str(item.get("query", ""))): item
        for item in geo.get("alignment_checks", [])
        if item.get("query")
    }
    normalized_source = _normalized_text(source_text)
    safe_snippets = []
    alignment_results = []

    for index, query in enumerate(queries):
        snippet = str(snippets[index]).strip() if index < len(snippets) else ""
        check = checks.get(_normalized_text(str(query)), {})
        evidence = str(check.get("source_evidence", "")).strip()
        evidence_found = bool(evidence) and _normalized_text(evidence) in normalized_source
        query_relevant = bool(check.get("query_relevant"))
        answer_supported = bool(check.get("answer_supported"))
        word_count = len(snippet.split())
        issues = []
        concern = str(check.get("concern", "")).strip()
        if concern:
            issues.append(concern)
        if not check:
            issues.append("The LLM did not return an alignment check for this query.")
        if not query_relevant:
            issues.append("The LLM did not confirm that the query matches the case study.")
        if not answer_supported:
            issues.append("The LLM flagged, or did not confirm, support for every answer claim.")
        if not evidence_found:
            issues.append("The quoted source evidence could not be verified in the document.")
        if not 40 <= word_count <= 60:
            issues.append("The answer is not within the required 40-60 word range.")

        verified = (
            query_relevant
            and answer_supported
            and evidence_found
            and 40 <= word_count <= 60
        )
        alignment_results.append(
            {
                "query": str(query),
                "verified": verified,
                "query_relevant": query_relevant,
                "answer_supported": answer_supported,
                "source_evidence": evidence,
                "evidence_found": evidence_found,
                "word_count": word_count,
                "concern": concern,
                "issues": issues,
            }
        )
        safe_snippets.append(snippet if verified else "")

    geo["direct_answer_snippets"] = safe_snippets
    geo["alignment_results"] = alignment_results


def _llm_failure_message(stage: str, exc: Exception) -> str:
    return f"LLM {stage} failed: {exc}"


def _fallback_recommendations(
    document: dict[str, Any],
    analysis: dict[str, Any],
    baseline: dict[str, Any],
    research_result: dict[str, Any],
    error: str,
) -> dict[str, Any]:
    keywords = (
        analysis.get("primary_keywords", [])
        + analysis.get("secondary_keywords", [])
        + research_result.get("suggestions", [])
    )
    assets = fallback_seo_elements(document, keywords)
    headings = document.get("headings", [])
    topic = assets["h1_suggestion"]
    faq_items = [
        {
            "question": f"What can B2B teams learn from {topic}?",
            "answer": (
                "Review the challenge, approach, and verified outcomes described "
                "in the source case study."
            ),
        },
        {
            "question": "Which results are documented?",
            "answer": (
                "Use only the metrics and outcomes explicitly stated in the source "
                "case study; verify them before publishing."
            ),
        },
    ]
    image_alt_text = [
        f"Image illustrating {heading.get('text', '').strip()}"
        for heading in headings[:3]
        if heading.get("text", "").strip()
    ]
    gap_items = [
        f"{item['location']}: {item['action']}"
        for item in baseline.get("checks", [])
        if item["status"] in {"warn", "fail"}
    ]
    return {
        **assets,
        "faqs": faq_items,
        "image_alt_text": image_alt_text,
        "internal_links": _sitemap_link_suggestions(analysis),
        "external_links": [],
        "rewritten_sections": [],
        "score": baseline.get("quality_score", 0),
        "gap_analysis": gap_items,
        "fallback_reason": error,
    }


def _fill_missing_recommendations(
    result: dict[str, Any], fallback: dict[str, Any]
) -> dict[str, Any]:
    fields = (
        "meta_title",
        "meta_description",
        "slug",
        "h1_suggestion",
        "outline",
        "faqs",
        "image_alt_text",
        "internal_links",
        "external_links",
        "cta",
    )
    for field in fields:
        if not result.get(field):
            result[field] = fallback.get(field, [])
    result["score"] = max(0, min(100, int(result.get("score") or fallback["score"])))
    result["gap_analysis"] = list(
        dict.fromkeys(result.get("gap_analysis", []) + fallback.get("gap_analysis", []))
    )
    return result


def analyze_node(state: dict[str, Any]) -> dict[str, Any]:
    if not state.get("document"):
        return {"analysis": {}, "status": "error"}
    document = state["document"]
    facts = candidate_facts(document.get("text", ""))
    slices = slice_for_llm(document, facts)
    research_result = state.get("research", {})
    title_terms = research_result.get("title_terms", {})
    payload = {
        **slices,
        "title_signals": {
            "title": research_result.get("title") or document.get("title", ""),
            "core_terms": title_terms.get("title_core_terms", [])[:12],
            "topic": title_terms.get("core_topic", ""),
            "technology_service": title_terms.get("technology_service", ""),
            "outcome": title_terms.get("outcome", ""),
            "trigger_queries": research_result.get("title_trigger_queries", [])[:8],
            "autocomplete_suggestions": research_result.get("suggestions", [])[:8],
        },
        "checklist": [
            {"item": item["item"], "status": item["status"]}
            for item in state.get("baseline", {}).get("checks", [])
            if item["status"] in {"fail", "warn"}
        ],
        "readability_signals": {
            "flesch_reading_ease": state.get("baseline", {}).get("readability"),
            "word_count": document.get("word_count", 0),
            "checks": [
                {
                    "item": item["item"],
                    "status": item["status"],
                    "detail": item["current"][:350],
                }
                for item in state.get("baseline", {}).get("checks", [])
                if item["category"] == "Readability"
            ][:3],
        },
        "competitors": _competitor_heading_lists(state),
    }
    calls = state.get("llm_calls", 0)
    if calls >= 2:
        return {
            "analysis": {},
            "errors": list(state.get("errors", [])) + ["LLM call limit reached."],
        }
    try:
        response = _invoke_schema(Analysis, ANALYZE_SYSTEM, payload)
        result = response.model_dump()
        _validate_ai_overview_answers(result, document.get("text", ""))
        result["locked_facts"] = list(
            dict.fromkeys(facts + [str(value) for value in result.get("locked_facts", []) if value])
        )[:100]
        result["secondary_keywords"] = list(
            dict.fromkeys(
                result.get("secondary_keywords", [])
                + state.get("research", {}).get("suggestions", [])
            )
        )[:20]
        actionable_baseline = check_seo(
            document,
            locked_facts=result["locked_facts"],
            allow_text_rewrites=True,
        )
        return {
            "analysis": result,
            "baseline": actionable_baseline,
            "analysis_available": True,
            "llm_calls": calls + 1,
        }
    except Exception as exc:
        warning = _llm_failure_message("analysis", exc)
        logger.warning("%s", warning)
        fallback = Analysis(
            locked_facts=facts,
            failed_items=[
                item["item"]
                for item in state.get("baseline", {}).get("checks", [])
                if item["status"] == "fail"
            ],
            warned_items=[
                item["item"]
                for item in state.get("baseline", {}).get("checks", [])
                if item["status"] == "warn"
            ],
        ).model_dump()
        return {
            "analysis": fallback,
            "analysis_available": False,
            "llm_calls": calls + 1,
            "llm_error": str(exc),
            "recommendation_mode": "Rule-Based Fallback",
            "warnings": list(state.get("warnings", [])) + [warning],
        }


def _all_rewrite_text(enhancement: dict[str, Any]) -> str:
    return "\n".join(
        str(section.get("text", ""))
        for section in enhancement.get("rewritten_sections", [])
    )


def _fact_is_preserved(fact: str, rewrite: str) -> bool:
    return re.search(r"(?<!\w)" + re.escape(fact) + r"(?!\w)", rewrite) is not None


def enhance_node(state: dict[str, Any]) -> dict[str, Any]:
    if not state.get("document"):
        return {"enhancement": {}, "status": "error"}
    if not state.get("analysis_available", True):
        error = state.get("llm_error", "LLM analysis did not complete.")
        return {
            "enhancement": _fallback_recommendations(
                state["document"],
                state.get("analysis", {}),
                state.get("baseline", {}),
                state.get("research", {}),
                error,
            ),
            "llm_calls": state.get("llm_calls", 0),
            "recommendation_mode": "Rule-Based Fallback",
        }
    calls = state.get("llm_calls", 0)
    if calls >= 2:
        return {
            "enhancement": {},
            "errors": list(state.get("errors", [])) + ["LLM call limit reached."],
        }
    document = state["document"]
    analysis = state.get("analysis", {})
    payload = {
        **slice_for_llm(document, analysis.get("locked_facts", [])),
        "intent": analysis.get("intent", ""),
        "keywords": {
            "primary": analysis.get("primary_keywords", [])[:5],
            "secondary": analysis.get("secondary_keywords", [])[:8],
            "long_tail": analysis.get("long_tail_keywords", [])[:8],
        },
        "issues": {
            "failed": analysis.get("failed_items", [])[:10],
            "warned": analysis.get("warned_items", [])[:10],
        },
        "competitors": _competitor_heading_lists(state),
    }
    try:
        response = _invoke_schema(Enhancement, ENHANCE_SYSTEM, payload)
        result = response.model_dump()
        fallback = _fallback_recommendations(
            document,
            analysis,
            state.get("baseline", {}),
            state.get("research", {}),
            "",
        )
        result = _fill_missing_recommendations(result, fallback)
        result["score"] = state.get("baseline", {}).get("quality_score", 0)
        rewrite = _all_rewrite_text(result)
        missing_facts = [
            fact
            for fact in analysis.get("locked_facts", [])
            if fact and not _fact_is_preserved(fact, rewrite)
        ]
        if missing_facts:
            result["rewritten_sections"] = []
            result.setdefault("gap_analysis", []).append(
                "Rewrite withheld because it did not preserve all locked facts."
            )
        sitemap_links = _sitemap_link_suggestions(analysis)
        if sitemap_links:
            result["internal_links"] = sitemap_links
        provider = _setting("LLM_PROVIDER", "gemini").lower()
        return {
            "enhancement": result,
            "llm_calls": calls + 1,
            "recommendation_mode": f"{provider.title()} LLM",
        }
    except Exception as exc:
        warning = _llm_failure_message("enhancement", exc)
        logger.warning("%s", warning)
        error = str(exc)
        return {
            "enhancement": _fallback_recommendations(
                document,
                analysis,
                state.get("baseline", {}),
                state.get("research", {}),
                error,
            ),
            "llm_calls": calls + 1,
            "llm_error": error,
            "recommendation_mode": "Rule-Based Fallback",
            "warnings": list(state.get("warnings", [])) + [warning],
        }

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
from app.schemas import Analysis, CaseStudyPageContent, Enhancement
from app.services.case_study_page import (
    TECH_LOGO_NAMES,
    TEMPLATE_PATH,
    build_case_study_page_markdown,
)
from app.services.assembler import build_optimized_case_study
from app.services.parser import candidate_facts, parse_document, slice_for_llm
from app.services.scorer import bounded_copy, check_seo, fallback_seo_elements
from app.services.seo_free import clean_filename_topic, research

logger = logging.getLogger(__name__)

_PUNCT_TRANSLATION = str.maketrans(
    {
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2013": "-",
        "\u2014": "-",
        "\u00a0": " ",
    }
)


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


def _load_sitemap_urls() -> list[str]:
    sitemap = Path(__file__).resolve().parents[2] / "data" / "sitemap_urls.txt"
    if not sitemap.is_file():
        return []
    try:
        lines = sitemap.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        logger.warning("Could not read sitemap URL list: %s", exc)
        return []
    urls: list[str] = []
    for line in lines:
        url = line.strip()
        if url and not url.startswith("#") and urlparse(url).scheme in {"http", "https"}:
            urls.append(url)
    return urls


def _sitemap_link_suggestions(analysis: dict[str, Any], limit: int = 5) -> list[str]:
    urls = _load_sitemap_urls()
    if not urls:
        return []
    keywords = (
        analysis.get("primary_keywords", [])
        + analysis.get("secondary_keywords", [])
    )
    ranked: list[tuple[bool, str, str]] = []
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
        for _, keyword, url in ranked[:limit]
    ]


def _filter_verified_internal_links(
    llm_links: list[str], allowed_urls: list[str], fallback_links: list[str]
) -> list[str]:
    if not allowed_urls:
        return []
    verified = [
        link
        for link in llm_links
        if any(url in str(link) for url in allowed_urls)
    ]
    return verified if verified else fallback_links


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
            "token_usage": {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
        }
    except Exception as exc:
        logger.exception("Document ingestion failed")
        return {
            "errors": list(state.get("errors", [])) + [f"Document ingestion failed: {exc}"],
            "status": "error",
            "llm_calls": 0,
            "token_usage": {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
        }


def research_node(state: dict[str, Any]) -> dict[str, Any]:
    if not state.get("document"):
        return {"research": {"suggestions": [], "competitors": [], "warnings": []}}
    document = state["document"]
    headings = document.get("headings", [])
    query = (
        next((h["text"] for h in headings if h.get("level") == "h1"), "")
        or document.get("title", "").strip()
        or next((h["text"] for h in headings if h.get("level") == "h2"), "")
        or clean_filename_topic(document.get("filename", ""))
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


def _extract_usage(raw_message: Any) -> dict[str, int]:
    meta = getattr(raw_message, "usage_metadata", None) or {}
    if not isinstance(meta, dict):
        return {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
    input_tokens = int(meta.get("input_tokens", 0) or 0)
    output_tokens = int(meta.get("output_tokens", 0) or 0)
    total_tokens = int(meta.get("total_tokens", input_tokens + output_tokens) or 0)
    return {
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "total_tokens": total_tokens,
    }


def _merge_usage(
    existing: dict[str, int] | None, current: dict[str, int]
) -> dict[str, int]:
    base = existing or {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
    return {
        "input_tokens": base.get("input_tokens", 0) + current.get("input_tokens", 0),
        "output_tokens": base.get("output_tokens", 0) + current.get("output_tokens", 0),
        "total_tokens": base.get("total_tokens", 0) + current.get("total_tokens", 0),
    }


def _invoke_schema(
    schema: type, system_prompt: str, payload: dict[str, Any]
) -> tuple[Any, dict[str, int]]:
    llm = _get_llm().with_structured_output(
        schema,
        method="json_schema",
        include_raw=True,
    )
    compact_payload = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    response = llm.invoke([("system", system_prompt), ("human", compact_payload)])
    if isinstance(response, dict):
        usage = _extract_usage(response.get("raw"))
        if response.get("parsing_error") or response.get("parsed") is None:
            raise ValueError(f"Structured output parsing failed: {response.get('parsing_error')}")
        return response["parsed"], usage
    return response, {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}


def _normalized_text(value: str) -> str:
    cleaned = value.translate(_PUNCT_TRANSLATION)
    return re.sub(r"\s+", " ", cleaned).strip().casefold()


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
        if not 35 <= word_count <= 70:
            issues.append(f"The answer ({word_count} words) is outside the 35-70 word snippet target.")

        verified = (
            query_relevant
            and answer_supported
            and evidence_found
            and 35 <= word_count <= 70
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
        "case_study_page": CaseStudyPageContent().model_dump(),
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

    # Keep meta title strictly within 50-60 chars and meta description within 140-160 chars
    raw_title = str(result.get("meta_title", "")).strip()
    if raw_title and not (50 <= len(raw_title) <= 60):
        result["meta_title"] = bounded_copy(raw_title, 50, 60, " | B2B Case Study")

    raw_desc = str(result.get("meta_description", "")).strip()
    if raw_desc and not (140 <= len(raw_desc) <= 160):
        result["meta_description"] = bounded_copy(
            raw_desc, 140, 160, " Explore key engineering lessons and verified results."
        )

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
        response, usage = _invoke_schema(Analysis, ANALYZE_SYSTEM, payload)
        total_usage = _merge_usage(state.get("token_usage"), usage)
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
        result["token_usage"] = usage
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
            "token_usage": total_usage,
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


def _fact_is_preserved(fact: str, rewrite: str) -> bool:
    return re.search(r"(?<!\w)" + re.escape(fact) + r"(?!\w)", rewrite) is not None


def _filter_safe_rewrites(
    rewrites: list[dict[str, Any]], locked_facts: list[str]
) -> tuple[list[dict[str, Any]], list[str]]:
    """Verify each rewritten section preserves all locked facts from its own before excerpt."""
    safe_rewrites: list[dict[str, Any]] = []
    warnings: list[str] = []

    for section in rewrites:
        label = section.get("location") or section.get("section") or "Section"
        before = str(section.get("before", "")).strip()
        after = str(section.get("text", "")).strip()
        if not after:
            continue
        if not before:
            warnings.append(
                f"Withheld rewrite for '{label}' because the original excerpt was omitted."
            )
            continue
        required_facts = [
            fact for fact in locked_facts if fact and _fact_is_preserved(fact, before)
        ]
        dropped = [
            fact for fact in required_facts if not _fact_is_preserved(fact, after)
        ]
        if dropped:
            warnings.append(
                f"Withheld rewrite for '{label}' (dropped locked facts: {', '.join(dropped)})."
            )
        else:
            safe_rewrites.append(section)

    return safe_rewrites, warnings


def enhance_node(state: dict[str, Any]) -> dict[str, Any]:
    if not state.get("document"):
        return {"enhancement": {}, "status": "error"}
    document = state["document"]
    analysis = state.get("analysis", {})
    baseline = state.get("baseline", {})

    if not state.get("analysis_available", True):
        error = state.get("llm_error", "LLM analysis did not complete.")
        fallback_enhancement = _fallback_recommendations(
            document,
            analysis,
            baseline,
            state.get("research", {}),
            error,
        )
        optimized_case_study = build_optimized_case_study(
            document,
            analysis,
            fallback_enhancement,
            baseline,
        )
        case_study_page_markdown = build_case_study_page_markdown(
            document, fallback_enhancement
        )
        return {
            "enhancement": fallback_enhancement,
            "optimized_case_study": optimized_case_study,
            "case_study_page_markdown": case_study_page_markdown,
            "llm_calls": state.get("llm_calls", 0),
            "recommendation_mode": "Rule-Based Fallback",
        }
    calls = state.get("llm_calls", 0)
    if calls >= 2:
        return {
            "enhancement": {},
            "errors": list(state.get("errors", [])) + ["LLM call limit reached."],
        }
    sitemap_candidates = _sitemap_link_suggestions(analysis, limit=8)
    allowed_sitemap_urls = _load_sitemap_urls()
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
        "available_internal_urls": sitemap_candidates,
        "case_study_page_template": TEMPLATE_PATH.read_text(encoding="utf-8"),
        "case_study_page_requirements": (
            "Populate source-backed content fields for the template inventory: "
            "client, industry, role/team, technologies, overview, challenge, solution, "
            "results, features, approach, before/after, delivery phases, and listing summary. "
            "For every populated field/item, quote an exact source_evidence excerpt from the "
            "supplied document slices. Leave unsupported fields empty. Do not select or invent "
            "a hero image or website route; those are resolved in the generated developer brief."
            " For technologies, use an exact name from the supplied website logo-key catalog "
            "when the source clearly supports that name; otherwise preserve the source name."
        ),
        "website_tech_logo_names": sorted(TECH_LOGO_NAMES),
        "competitors": _competitor_heading_lists(state),
    }
    try:
        response, usage = _invoke_schema(Enhancement, ENHANCE_SYSTEM, payload)
        total_usage = _merge_usage(state.get("token_usage"), usage)
        result = response.model_dump()
        fallback = _fallback_recommendations(
            document,
            analysis,
            baseline,
            state.get("research", {}),
            "",
        )
        result = _fill_missing_recommendations(result, fallback)
        result["score"] = baseline.get("quality_score", 0)
        safe_rewrites, fact_warnings = _filter_safe_rewrites(
            result.get("rewritten_sections", []),
            analysis.get("locked_facts", []),
        )
        if not safe_rewrites and baseline.get("sentence_rewrites"):
            safe_rewrites = [
                {
                    "section": "Readability",
                    "location": item["location"],
                    "before": item["before"],
                    "text": item["after"],
                    "why": "Splits long sentence at clause boundaries while preserving all facts.",
                }
                for item in baseline.get("sentence_rewrites", [])
            ]
        result["rewritten_sections"] = safe_rewrites
        if fact_warnings:
            result.setdefault("gap_analysis", []).extend(fact_warnings)
        result["internal_links"] = _filter_verified_internal_links(
            result.get("internal_links", []),
            allowed_sitemap_urls,
            sitemap_candidates[:5],
        )
        result["token_usage"] = total_usage
        optimized_case_study = build_optimized_case_study(
            document,
            analysis,
            result,
            baseline,
        )
        case_study_page_markdown = build_case_study_page_markdown(document, result)
        provider = _setting("LLM_PROVIDER", "gemini").lower()
        return {
            "enhancement": result,
            "optimized_case_study": optimized_case_study,
            "case_study_page_markdown": case_study_page_markdown,
            "llm_calls": calls + 1,
            "token_usage": total_usage,
            "recommendation_mode": f"{provider.title()} LLM",
        }
    except Exception as exc:
        warning = _llm_failure_message("enhancement", exc)
        logger.warning("%s", warning)
        error = str(exc)
        fallback_enhancement = _fallback_recommendations(
            document,
            analysis,
            baseline,
            state.get("research", {}),
            error,
        )
        optimized_case_study = build_optimized_case_study(
            document,
            analysis,
            fallback_enhancement,
            baseline,
        )
        case_study_page_markdown = build_case_study_page_markdown(
            document, fallback_enhancement
        )
        return {
            "enhancement": fallback_enhancement,
            "optimized_case_study": optimized_case_study,
            "case_study_page_markdown": case_study_page_markdown,
            "llm_calls": calls + 1,
            "llm_error": error,
            "recommendation_mode": "Rule-Based Fallback",
            "warnings": list(state.get("warnings", [])) + [warning],
        }
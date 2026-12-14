"""Shared graph state."""

from typing import Any, TypedDict


class SEOState(TypedDict, total=False):
    filename: str
    file_bytes: bytes
    document: dict[str, Any]
    baseline: dict[str, Any]
    research: dict[str, Any]
    analysis: dict[str, Any]
    enhancement: dict[str, Any]
    optimized_case_study: dict[str, Any]
    case_study_page_markdown: str
    warnings: list[str]
    errors: list[str]
    llm_calls: int
    token_usage: dict[str, int]
    analysis_available: bool
    llm_error: str
    recommendation_mode: str
    status: str
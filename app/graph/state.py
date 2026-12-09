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
    warnings: list[str]
    errors: list[str]
    llm_calls: int
    analysis_available: bool
    llm_error: str
    recommendation_mode: str
    status: str

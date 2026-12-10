"""Create a fact-safe optimized DOCX copy with a recommendations appendix."""

from __future__ import annotations

import re
from io import BytesIO
from typing import Any

from docx import Document
from docx.enum.text import WD_BREAK
from docx.oxml.text.paragraph import CT_P
from docx.shared import Pt
from docx.text.paragraph import Paragraph

from app.services.parser import candidate_facts


def _add_plain_paragraph(document, text: str = "") -> Paragraph:
    element = document._body._body.add_p()
    paragraph = Paragraph(element, document._body)
    if text:
        paragraph.add_run(text)
    return paragraph


def _contains_exact_fact(fact: str, text: str) -> bool:
    return (
        re.search(r"(?<!\w)" + re.escape(fact) + r"(?!\w)", text) is not None
    )


def _replace_paragraph_text(paragraph: Paragraph, text: str) -> None:
    paragraph.clear()
    parts = text.splitlines()
    for index, part in enumerate(parts):
        if index:
            paragraph.add_run().add_break()
        paragraph.add_run(part)


def _add_labeled_text(document, label: str, value: str) -> None:
    paragraph = _add_plain_paragraph(document)
    paragraph.add_run(f"{label}: ").bold = True
    paragraph.add_run(value or "Not provided.")


def _add_heading(document, text: str, level: int) -> None:
    style_name = f"Heading {level}"
    if any(style.name == style_name for style in document.styles):
        document.add_heading(text, level=level)
        return
    paragraph = _add_plain_paragraph(document)
    run = paragraph.add_run(text)
    run.bold = True
    run.font.size = Pt({1: 16, 2: 14, 3: 12}.get(level, 12))


def _add_list_item(document, text: str) -> None:
    if any(style.name == "List Bullet" for style in document.styles):
        document.add_paragraph(str(text), style="List Bullet")
    else:
        _add_plain_paragraph(document, f"- {text}")


def _append_recommendations(document, result: dict[str, Any], applied: list[dict[str, str]], deferred: list[dict[str, str]]) -> None:
    analysis = result.get("analysis", {})
    enhancement = result.get("enhancement", {})
    baseline = result.get("baseline", {})
    research = result.get("research", {})
    geo = analysis.get("ai_overview_keywords", {})

    _add_plain_paragraph(document).add_run().add_break(WD_BREAK.PAGE)
    _add_heading(document, "SEO Recommendations — Review Before Publishing", level=1)
    _add_plain_paragraph(
        document,
        "Only exact, uniquely matched rewrites that preserved the relevant locked "
        "facts were applied to the original text. The recommendations below are "
        "suggestions and should be reviewed before publication."
    )

    score = baseline.get("quality_score", enhancement.get("score", 0))
    _add_labeled_text(document, "Deterministic SEO score", f"{score}/100")
    _add_labeled_text(
        document, "Recommendation mode", result.get("recommendation_mode", "Unknown")
    )

    _add_heading(document, "Applied safe rewrites", level=2)
    if applied:
        for item in applied:
            _add_heading(document, item.get("location") or "Content", level=3)
            _add_labeled_text(document, "Why", item.get("why", ""))
            _add_labeled_text(document, "Before", item.get("before", ""))
            _add_labeled_text(document, "After", item.get("text", ""))
    else:
        _add_plain_paragraph(
            document,
            "No rewrite could be applied safely. Original case-study content was "
            "left unchanged."
        )

    _add_heading(document, "Recommended metadata and page elements", level=2)
    for label, key in (
        ("Meta title", "meta_title"),
        ("Meta description", "meta_description"),
        ("URL slug", "slug"),
        ("Suggested H1", "h1_suggestion"),
        ("Call to action", "cta"),
    ):
        _add_labeled_text(document, label, enhancement.get(key, ""))
    _add_heading(document, "Suggested H1-H3 outline", level=3)
    for item in enhancement.get("outline", []):
        _add_list_item(document, str(item))

    _add_heading(document, "FAQs", level=3)
    for faq in enhancement.get("faqs", []):
        _add_labeled_text(document, "Question", faq.get("question", ""))
        _add_labeled_text(document, "Answer", faq.get("answer", ""))

    _add_heading(document, "Image alt text", level=3)
    for item in enhancement.get("image_alt_text", []):
        _add_list_item(document, str(item))

    for label, key in (
        ("Internal link suggestions", "internal_links"),
        ("External link suggestions", "external_links"),
    ):
        _add_heading(document, label, level=3)
        for item in enhancement.get(key, []):
            _add_list_item(document, str(item))

    _add_heading(document, "Google AI Overview (GEO)", level=2)
    title_terms = geo.get("title_core_terms") or research.get("title_terms", {}).get(
        "title_core_terms", []
    )
    _add_labeled_text(document, "Title core terms", ", ".join(title_terms))
    for query in research.get("title_trigger_queries", []):
        _add_list_item(document, str(query))
    queries = geo.get("ai_overview_queries", [])
    snippets = geo.get("direct_answer_snippets", [])
    for index, query in enumerate(queries):
        _add_heading(document, str(query), level=3)
        answer = snippets[index] if index < len(snippets) else ""
        _add_plain_paragraph(
            document, answer or "No grounded answer snippet was returned."
        )
    for suggestion in research.get("suggestions", []):
        _add_list_item(document, str(suggestion))

    _add_heading(document, "Checklist fixes", level=2)
    for item in baseline.get("checks", []):
        _add_heading(
            document,
            f"{item.get('status', 'review').upper()}: {item.get('item', 'SEO check')}",
            3,
        )
        _add_labeled_text(document, "Where", item.get("location", ""))
        _add_labeled_text(document, "What was found", item.get("current", ""))
        _add_labeled_text(document, "How to improve", item.get("action", ""))
        _add_labeled_text(document, "Replacement", item.get("replacement", ""))

    _add_heading(document, "Rewrites to apply manually", level=2)
    if deferred:
        for item in deferred:
            _add_heading(document, item.get("location") or "Content", level=3)
            _add_labeled_text(document, "Why", item.get("why", ""))
            _add_labeled_text(document, "Before", item.get("before", ""))
            _add_labeled_text(document, "Suggested after", item.get("text", ""))
            _add_labeled_text(document, "Reason not auto-applied", item["reason"])
    else:
        _add_plain_paragraph(document, "There are no deferred rewrites.")

    return document


def build_optimized_docx(source_bytes: bytes, result: dict[str, Any]) -> bytes:
    """Apply safe exact-paragraph rewrites and append the remaining suggestions."""
    document = Document(BytesIO(source_bytes))
    paragraphs = [
        Paragraph(element, document)
        for element in document._element.body.iter()
        if isinstance(element, CT_P)
    ]
    locked_facts = [
        str(fact)
        for fact in result.get("analysis", {}).get("locked_facts", [])
        if fact
    ]
    applied: list[dict[str, str]] = []
    deferred: list[dict[str, str]] = []

    for rewrite in result.get("enhancement", {}).get("rewritten_sections", []):
        before = str(rewrite.get("before", "")).strip()
        after = str(rewrite.get("text", "")).strip()
        item = {
            "location": str(rewrite.get("location") or rewrite.get("section") or "Content"),
            "before": before,
            "text": after,
            "why": str(rewrite.get("why", "")),
        }
        matches = [paragraph for paragraph in paragraphs if paragraph.text.strip() == before]
        if not before or not after:
            item["reason"] = "The rewrite did not include both original and replacement text."
        elif len(matches) != 1:
            item["reason"] = (
                "The original text was not found exactly once as a DOCX paragraph."
            )
        else:
            applicable_facts = list(
                dict.fromkeys(
                    candidate_facts(before)
                    + [fact for fact in locked_facts if _contains_exact_fact(fact, before)]
                )
            )
            missing_facts = [
                fact for fact in applicable_facts if not _contains_exact_fact(fact, after)
            ]
            if missing_facts:
                item["reason"] = (
                    "The replacement did not preserve locked facts: "
                    + ", ".join(missing_facts)
                )
            else:
                _replace_paragraph_text(matches[0], after)
                applied.append(item)
                continue
        deferred.append(item)

    document = _append_recommendations(document, result, applied, deferred)
    output = BytesIO()
    document.save(output)
    return output.getvalue()

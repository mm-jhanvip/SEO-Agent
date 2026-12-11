"""Deterministic SEO checks, actionable fixes, and zero-token recommendations."""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

import textstat

from app.services.parser import candidate_facts


def _source_title(document: dict[str, Any]) -> str:
    if document.get("title", "").strip():
        return document["title"].strip()
    headings = document.get("headings", [])
    for level in ("h1", "h2"):
        heading = next(
            (item.get("text", "").strip() for item in headings if item.get("level") == level),
            "",
        )
        if heading:
            return heading
    filename = Path(document.get("filename", "case-study")).stem
    return re.sub(r"[-_]+", " ", filename).strip() or "B2B Case Study"


def bounded_copy(text: str, minimum: int, maximum: int, filler: str) -> str:
    result = re.sub(r"\s+", " ", text).strip()
    if len(result) > maximum:
        shortened = result[:maximum].rsplit(" ", 1)[0].rstrip(" ,:;|-")
        result = shortened if len(shortened) >= minimum else result[:maximum].rstrip()
    if len(result) < minimum:
        addition = filler
        if result and not result.endswith((".", "!", "?")):
            addition = " " + addition
        result = (result + addition)[:maximum].rstrip()
        if len(result) < minimum:
            result = (result + " Practical B2B Guide")[:maximum].rstrip()
    return result


def _clean_slug(value: str) -> str:
    ascii_value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_value.lower()).strip("-")
    return slug or "b2b-case-study"


def fallback_seo_elements(
    document: dict[str, Any], keywords: list[str] | None = None
) -> dict[str, Any]:
    """Build safe metadata and an outline without an LLM or unsupported claims."""
    source_title = _source_title(document)
    keyword = next((str(value).strip() for value in (keywords or []) if str(value).strip()), "")
    title_core = keyword if keyword and keyword.lower() not in source_title.lower() else source_title
    meta_title = bounded_copy(
        f"{title_core} | B2B Case Study: Strategy, Results & Lessons",
        50,
        60,
        " | B2B Case Study: Strategy and Results",
    )
    topic = keyword or source_title
    description = bounded_copy(
        f"Explore {topic} in this case study. Review the documented challenge, "
        "approach, and results, then find practical takeaways your B2B team can "
        "apply to future projects.",
        140,
        160,
        " Get practical ideas for your next B2B project.",
    )
    h1 = (
        f"{keyword}: {source_title}"
        if keyword and keyword.lower() not in source_title.lower()
        else source_title
    )
    h1 = bounded_copy(h1, 1, 120, "")
    headings = document.get("headings", [])
    outline = [f"H1: {h1}"]
    for item in headings:
        level = item.get("level", "h2").upper()
        if level in {"H2", "H3"} and item.get("text", "").strip():
            candidate = f"{level}: {item['text'].strip()}"
            if candidate not in outline:
                outline.append(candidate)
        if len(outline) >= 15:
            break
    if len(outline) == 1:
        outline.extend(
            [
                "H2: Challenge and objectives (use source-supported details)",
                "H2: Approach and implementation (use source-supported details)",
                "H2: Results and lessons (include verified outcomes only)",
            ]
        )
    return {
        "meta_title": meta_title,
        "meta_description": description,
        "slug": _clean_slug(source_title)[:80].rstrip("-") or "b2b-case-study",
        "h1_suggestion": h1,
        "outline": outline,
        "cta": (
            "Discuss how these lessons could support your team's goals. "
            "Contact our team to explore a B2B solution."
        ),
    }


def generate_json_ld(
    document: dict[str, Any], enhancement: dict[str, Any]
) -> str:
    """Build copy-pasteable Article + FAQPage JSON-LD structured data with zero LLM tokens."""
    headline = (
        enhancement.get("h1_suggestion")
        or enhancement.get("meta_title")
        or _source_title(document)
    )
    description = (
        enhancement.get("meta_description")
        or document.get("meta_description")
        or ""
    )
    graph: list[dict[str, Any]] = [
        {
            "@type": "Article",
            "headline": headline[:110],
            "description": description,
            "wordCount": document.get("word_count", 0),
            "articleSection": "Case Study",
        }
    ]
    faqs = [
        faq
        for faq in enhancement.get("faqs", [])
        if faq.get("question") and faq.get("answer")
    ]
    if faqs:
        graph.append(
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": str(faq["question"]).strip(),
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": str(faq["answer"]).strip(),
                        },
                    }
                    for faq in faqs
                ],
            }
        )
    payload = {"@context": "https://schema.org", "@graph": graph}
    return (
        '<script type="application/ld+json">\n'
        f"{json.dumps(payload, indent=2, ensure_ascii=False)}\n"
        "</script>"
    )


def _sentences(text: str) -> list[str]:
    results: list[str] = []
    for block in re.split(r"\n+", text.strip()):
        cleaned = block.strip()
        if not cleaned:
            continue
        for part in re.split(r"(?<=[.!?])\s+", cleaned):
            sentence = part.strip()
            if sentence:
                results.append(sentence)
    return results


def _sentence_word_count(sentence: str) -> int:
    return len(re.findall(r"\b[\w'-]+\b", sentence))


def _split_long_sentence(sentence: str, locked_facts: list[str]) -> str:
    """Add visual clause breaks only when the exact word sequence and facts remain."""
    clauses = re.split(r"(?<=[,;:])\s+", sentence.strip())
    if len(clauses) < 2:
        return ""
    replacement = "\n".join(clauses)
    original_words = re.findall(r"\b[\w'-]+\b", sentence.lower())
    replacement_words = re.findall(r"\b[\w'-]+\b", replacement.lower())
    if original_words != replacement_words:
        return ""
    facts = list(dict.fromkeys(candidate_facts(sentence) + locked_facts))
    if any(fact not in replacement for fact in facts):
        return ""
    return replacement


def _split_dense_paragraph(paragraph: str, locked_facts: list[str]) -> str:
    sentences = _sentences(paragraph)
    if len(sentences) < 4:
        return ""
    groups = [" ".join(sentences[index : index + 3]) for index in range(0, len(sentences), 3)]
    replacement = "\n\n".join(groups)
    original_words = re.findall(r"\b[\w'-]+\b", paragraph.lower())
    replacement_words = re.findall(r"\b[\w'-]+\b", replacement.lower())
    if original_words != replacement_words:
        return ""
    facts = list(dict.fromkeys(candidate_facts(paragraph) + locked_facts))
    if any(fact not in replacement for fact in facts):
        return ""
    return replacement


def _range_score(value: int, minimum: int, maximum: int) -> float:
    if minimum <= value <= maximum:
        return 100.0
    distance = minimum - value if value < minimum else value - maximum
    return max(0.0, 100.0 - (distance / max(minimum, maximum)) * 100.0)


def check_seo(
    document: dict[str, Any],
    locked_facts: list[str] | None = None,
    allow_text_rewrites: bool = False,
) -> dict[str, Any]:
    text = document.get("text", "")
    title = document.get("title", "")
    description = document.get("meta_description", "")
    headings = document.get("headings", [])
    links = document.get("links", [])
    word_count = document.get("word_count", 0)
    assets = fallback_seo_elements(document)
    heading_items = [
        item
        for item in headings
        if re.fullmatch(r"h[1-6]", item.get("level", ""))
    ]
    h1_items = [item for item in heading_items if item["level"] == "h1"]
    heading_levels = [int(item["level"][1:]) for item in heading_items]
    hierarchy_valid = bool(heading_levels) and heading_levels[0] == 1 and all(
        level <= previous + 1
        for previous, level in zip(heading_levels, heading_levels[1:])
    )
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n", text) if part.strip()]
    sentence_items = [
        (index, sentence)
        for index, sentence in enumerate(_sentences(text), start=1)
        if _sentence_word_count(sentence) > 25
    ]
    long_paragraphs = [
        (index, paragraph)
        for index, paragraph in enumerate(paragraphs, start=1)
        if len(paragraph.split()) > 120
    ]
    locked_facts = locked_facts or []
    detected_facts = list(dict.fromkeys(candidate_facts(text) + locked_facts))
    flesch_reading_ease = getattr(textstat, "flesch_reading_ease")
    readability = float(flesch_reading_ease(text)) if word_count >= 30 else None
    readability_good = readability is not None and readability >= 50 and not sentence_items
    paragraph_good = len(paragraphs) >= 3 and not long_paragraphs

    def check(
        item: str,
        category: str,
        status: str,
        location: str,
        current: str,
        action: str,
        replacement: str,
    ) -> dict[str, str]:
        return {
            "item": item,
            "category": category,
            "status": status,
            "location": location,
            "current": current,
            "action": action,
            "replacement": replacement,
            "detail": current,
        }

    content_replacement = (
        "## Results and key takeaways\n"
        "Summarize only the verified results, timeframe, and lessons already present in this case study."
    )
    content_check = check(
        "Content length (at least 300 words)",
        "Content",
        "pass" if word_count >= 300 else "warn",
        "Body",
        f"Document contains {word_count} words.",
        "Keep the body length." if word_count >= 300 else "Expand the case study with source-supported detail.",
        "No replacement required." if word_count >= 300 else content_replacement,
    )
    proof_count = len(detected_facts)
    proof_check = check(
        "Quantified outcomes & proof metrics (2+ figures)",
        "Content",
        "pass" if proof_count >= 2 else "warn",
        "Results / Body",
        (
            f"Detected {proof_count} numeric metrics ({', '.join(detected_facts[:5])})."
            if proof_count
            else "No quantified metrics, percentages, or benchmarks detected."
        ),
        (
            "Keep concrete metrics visible in headings and results."
            if proof_count >= 2
            else "Highlight verified metrics (e.g., % gain, hours saved, latency drop) from the project."
        ),
        (
            "No replacement required."
            if proof_count >= 2
            else "## Key Results\n- **[Verified Metric 1]:** Before vs. after impact\n- **[Verified Metric 2]:** Time or cost saved"
        ),
    )
    h1_current = "; ".join(item.get("text", "") for item in h1_items) or "No H1 element found."
    h1_check = check(
        "Single descriptive H1",
        "Structure",
        "pass" if len(h1_items) == 1 else "fail" if len(h1_items) > 1 else "warn",
        "H1",
        h1_current,
        "Keep one H1." if len(h1_items) == 1 else "Use one H1 for the page's main subject.",
        "No replacement required."
        if len(h1_items) == 1
        else f"# {assets['h1_suggestion']}",
    )
    title_check = check(
        "Meta title (50-60 characters)",
        "Metadata",
        "pass" if 50 <= len(title) <= 60 else "warn",
        "Title",
        f"{title} ({len(title)} chars)" if title else "No <title> element found.",
        "Keep the current title."
        if 50 <= len(title) <= 60
        else "Set a concise 50-60 character title in page metadata.",
        "No replacement required."
        if 50 <= len(title) <= 60
        else f"<title>{assets['meta_title']}</title>",
    )
    description_check = check(
        "Meta description (140-160 characters)",
        "Metadata",
        "pass" if 140 <= len(description) <= 160 else "warn",
        "Meta description",
        f"{description} ({len(description)} chars)"
        if description
        else "No meta description found.",
        "Keep the current description."
        if 140 <= len(description) <= 160
        else "Set a concise 140-160 character summary in page metadata.",
        "No replacement required."
        if 140 <= len(description) <= 160
        else f'<meta name="description" content="{assets["meta_description"]}">',
    )
    heading_check = check(
        "Descriptive headings",
        "Structure",
        "pass" if len(heading_items) >= 2 else "warn",
        "Body headings",
        "; ".join(item.get("text", "") for item in heading_items[:5])
        or "No H1-H6 headings found.",
        "Keep descriptive headings."
        if len(heading_items) >= 2
        else "Add section headings that describe source-supported content.",
        "No replacement required."
        if len(heading_items) >= 2
        else "## Challenge and objectives\n## Approach and implementation\n## Results and lessons",
    )
    hierarchy_issue_index = next(
        (
            index
            for index, (previous, level) in enumerate(
                zip(heading_levels, heading_levels[1:]), start=2
            )
            if level > previous + 1
        ),
        None,
    )
    if not heading_levels:
        hierarchy_current = "No heading hierarchy found."
        hierarchy_location = "Body headings"
        hierarchy_replacement = f"# {assets['h1_suggestion']}"
    elif hierarchy_valid:
        hierarchy_current = "Heading levels are sequential."
        hierarchy_location = "Body headings"
        hierarchy_replacement = "No replacement required."
    else:
        item = (
            heading_items[hierarchy_issue_index - 1]
            if hierarchy_issue_index
            else heading_items[0]
        )
        target_level = (
            1
            if hierarchy_issue_index is None
            else heading_levels[hierarchy_issue_index - 2] + 1
        )
        hierarchy_current = f'{item["level"].upper()}: {item.get("text", "")}'
        hierarchy_location = f"Heading #{hierarchy_issue_index or 1}"
        hierarchy_replacement = f"{'#' * target_level} {item.get('text', '')}"
    hierarchy_check = check(
        "Heading hierarchy",
        "Structure",
        "pass" if hierarchy_valid else "fail" if heading_levels else "warn",
        hierarchy_location,
        hierarchy_current,
        "Keep the sequential heading levels."
        if hierarchy_valid
        else "Use one H1 and do not skip heading levels.",
        hierarchy_replacement,
    )
    link_current = ", ".join(links[:5]) if links else "No links found."
    link_check = check(
        "Internal and external links",
        "Links",
        "pass" if links else "warn",
        "Links in body copy",
        link_current,
        "Review existing links." if links else "Add a relevant, verified internal link.",
        "No replacement required."
        if links
        else f"[Related {assets['slug']} resource](/replace-with-a-relevant-page)",
    )
    readability_status = "pass" if readability_good else "warn"
    if readability is None:
        readability_current = "Not enough text to calculate a reliable Flesch score."
    else:
        readability_current = f"Flesch reading ease: {readability:.1f} (B2B target: 50+)."
    rewrite_examples = []
    for sentence_index, sentence in sentence_items[:3] if allow_text_rewrites else []:
        replacement = _split_long_sentence(sentence, locked_facts)
        if not replacement:
            continue
        rewrite_examples.append(
            {
                "location": f"Body sentence #{sentence_index}",
                "before": sentence,
                "after": replacement,
            }
        )
    readability_current += " " + "; ".join(
        f"Body sentence #{sentence_index} ({_sentence_word_count(sentence)} words): {sentence}"
        for sentence_index, sentence in sentence_items[:3]
    )
    readability_replacement = (
        "\n\n".join(
            f"Before: {item['before']}\nAfter:\n{item['after']}" for item in rewrite_examples
        )
        if rewrite_examples
        else "No replacement required."
        if readability_good
        else "Shorten sentences to 25 words or fewer while keeping all names, metrics, and outcomes unchanged."
    )
    readability_check = check(
        "Readable copy (Flesch 50+; sentences <=25 words)",
        "Readability",
        readability_status,
        rewrite_examples[0]["location"]
        if rewrite_examples
        else f"Body sentence #{sentence_items[0][0]}"
        if sentence_items
        else "Body copy",
        readability_current.strip(),
        "Keep the current reading level." if readability_good else "Split long sentences at existing clause boundaries.",
        readability_replacement,
    )
    paragraph_current = (
        f"{len(paragraphs)} paragraphs; "
        + "; ".join(
            f"Paragraph #{index} ({len(paragraph.split())} words): {paragraph}"
            for index, paragraph in long_paragraphs[:2]
        )
        if long_paragraphs
        else f"{len(paragraphs)} paragraphs."
    )
    paragraph_replacements = []
    for index, paragraph in long_paragraphs[:2]:
        replacement = (
            _split_dense_paragraph(paragraph, locked_facts)
            if allow_text_rewrites
            else ""
        )
        paragraph_replacements.append(
            f"Paragraph #{index}:\n{replacement}"
            if replacement
            else f"Paragraph #{index}: Split into shorter paragraphs at sentence boundaries; preserve the original wording and facts."
        )
    paragraph_check = check(
        "Paragraph structure (3+ paragraphs; <=120 words each)",
        "Readability",
        "pass" if paragraph_good else "warn",
        f"Body paragraph #{long_paragraphs[0][0]}" if long_paragraphs else "Body",
        paragraph_current,
        "Keep the current paragraph breaks."
        if paragraph_good
        else "Break up dense paragraphs without changing the source wording.",
        "No replacement required."
        if paragraph_good
        else "\n\n".join(paragraph_replacements)
        or "Add paragraph breaks after complete sentences.",
    )

    checks = [
        content_check,
        proof_check,
        h1_check,
        title_check,
        description_check,
        heading_check,
        hierarchy_check,
        link_check,
        readability_check,
        paragraph_check,
    ]
    passed = sum(item["status"] == "pass" for item in checks)
    categories = {}
    for category in ("Content", "Metadata", "Structure", "Readability", "Links"):
        category_checks = [item for item in checks if item["category"] == category]
        category_passed = sum(item["status"] == "pass" for item in category_checks)
        categories[category] = {
            "passed": category_passed,
            "total": len(category_checks),
        }

    length_score = min(100.0, word_count * 100.0 / 500)
    proof_score = min(100.0, proof_count * 50.0)
    content_score = length_score * 0.7 + proof_score * 0.3
    title_score = _range_score(len(title), 50, 60) if title else 0.0
    description_score = _range_score(len(description), 140, 160) if description else 0.0
    metadata_score = (title_score + description_score) / 2
    structure_score = (
        (100.0 if len(h1_items) == 1 else 0.0) * 0.4
        + min(100.0, len(heading_items) * 25.0) * 0.3
        + (100.0 if hierarchy_valid else 0.0) * 0.3
    )
    flesch_score = (
        max(0.0, min(100.0, readability * 100.0 / 50))
        if readability is not None
        else 0.0
    )
    long_sentence_ratio = len(sentence_items) / max(1, len(_sentences(text)))
    sentence_score = max(0.0, 100.0 * (1.0 - long_sentence_ratio))
    paragraph_score = (
        min(100.0, len(paragraphs) * 100.0 / 3)
        if len(paragraphs) < 3
        else 100.0
    )
    if long_paragraphs:
        paragraph_score *= max(
            0.0,
            1.0
            - sum(len(paragraph.split()) - 120 for _, paragraph in long_paragraphs)
            / max(1, word_count),
        )
    readability_score = (
        flesch_score * 0.6 + sentence_score * 0.2 + paragraph_score * 0.2
    )
    link_score = min(100.0, len(links) * 100.0 / 3)
    category_scores = {
        "Content": content_score,
        "Metadata": metadata_score,
        "Structure": structure_score,
        "Readability": readability_score,
        "Links": link_score,
    }
    for category, score in category_scores.items():
        categories[category]["score"] = round(score)
    quality_score = round(sum(category_scores.values()) / len(category_scores))

    return {
        "score": round(60 * passed / len(checks)),
        "quality_score": quality_score,
        "checks": checks,
        "categories": categories,
        "word_count": word_count,
        "readability": readability,
        "sentence_rewrites": rewrite_examples,
    }
"""Deterministic assembly and re-scoring of full optimized case studies."""

from __future__ import annotations

import re
from io import BytesIO
from typing import Any

from app.services.scorer import check_seo, generate_json_ld


def _apply_rewrite_patch(body: str, before: str, after: str) -> tuple[str, bool]:
    """Replace an exact or whitespace-normalized excerpt inside the full case study."""
    clean_before = before.strip()
    clean_after = after.strip()
    if not clean_before or not clean_after:
        return body, False
    if clean_before in body:
        return body.replace(clean_before, clean_after, 1), True

    tokens = clean_before.split()
    if len(tokens) < 4:
        return body, False
    pattern = re.compile(r"\s+".join(re.escape(token) for token in tokens))
    updated, count = pattern.subn(lambda _: clean_after, body, count=1)
    return updated, count > 0


def _restore_markdown_headings(
    text: str, headings: list[dict[str, str]], h1_suggestion: str
) -> str:
    """Ensure H1-H3 headings are formatted cleanly in Markdown."""
    heading_map: dict[str, int] = {}
    has_h1 = False
    for item in headings:
        raw_text = str(item.get("text", "")).strip()
        level_str = str(item.get("level", "h2")).lower()
        if raw_text and re.fullmatch(r"h[1-6]", level_str):
            level = int(level_str[1:])
            if level == 1:
                has_h1 = True
            heading_map[raw_text.casefold()] = level

    formatted_blocks: list[str] = []
    for block in re.split(r"\n\s*\n", text.strip()):
        stripped = block.strip()
        if not stripped:
            continue
        clean_line = re.sub(r"^#{1,6}\s+", "", stripped).strip()
        level = heading_map.get(clean_line.casefold())
        if level is not None:
            if level == 1 and h1_suggestion:
                formatted_blocks.append(f"# {h1_suggestion.strip()}")
            else:
                formatted_blocks.append(f"{'#' * level} {clean_line}")
        else:
            formatted_blocks.append(stripped)

    assembled = "\n\n".join(formatted_blocks)
    if not has_h1 and h1_suggestion.strip():
        assembled = f"# {h1_suggestion.strip()}\n\n{assembled}".strip()
    return assembled


def _extract_urls(link_suggestions: list[str]) -> list[str]:
    urls: list[str] = []
    for entry in link_suggestions:
        match = re.search(r"https?://\S+|/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=-]+", str(entry))
        if match:
            urls.append(match.group(0).rstrip(".,);"))
    return list(dict.fromkeys(urls))


def build_optimized_case_study(
    document: dict[str, Any],
    analysis: dict[str, Any],
    enhancement: dict[str, Any],
    baseline: dict[str, Any],
) -> dict[str, Any]:
    """Produce a complete, publish-ready case study and re-score it deterministically."""
    body = str(document.get("text", "")).strip()
    applied_rewrites: list[dict[str, str]] = []
    unmatched_rewrites: list[dict[str, str]] = []

    for rewrite in enhancement.get("rewritten_sections", []):
        before = str(rewrite.get("before", ""))
        after = str(rewrite.get("text", ""))
        label = str(rewrite.get("location") or rewrite.get("section") or "Section")
        body, matched = _apply_rewrite_patch(body, before, after)
        entry = {"location": label, "before": before, "after": after}
        if matched:
            applied_rewrites.append(entry)
        else:
            unmatched_rewrites.append(entry)

    markdown_body = _restore_markdown_headings(
        body,
        document.get("headings", []),
        str(enhancement.get("h1_suggestion", "")),
    )

    faqs = [
        faq
        for faq in enhancement.get("faqs", [])
        if str(faq.get("question", "")).strip() and str(faq.get("answer", "")).strip()
    ]
    if faqs:
        faq_lines = ["## Frequently Asked Questions"]
        for faq in faqs:
            faq_lines.append(f"### {str(faq['question']).strip()}")
            faq_lines.append(str(faq["answer"]).strip())
        markdown_body = f"{markdown_body}\n\n" + "\n\n".join(faq_lines)

    internal_links = enhancement.get("internal_links", [])
    if internal_links and not document.get("links"):
        related_lines = ["## Related Resources"]
        for item in internal_links[:3]:
            related_lines.append(f"- {item}")
        markdown_body = f"{markdown_body}\n\n" + "\n".join(related_lines)

    cta = str(enhancement.get("cta", "")).strip()
    if cta:
        markdown_body = f"{markdown_body}\n\n## Next Steps\n\n{cta}"

    meta_title = str(enhancement.get("meta_title", "")).strip()
    meta_description = str(enhancement.get("meta_description", "")).strip()
    slug = str(enhancement.get("slug", "")).strip()

    parsed_headings: list[dict[str, str]] = []
    for line in markdown_body.splitlines():
        match = re.match(r"^(#{1,6})\s+(.+)$", line.strip())
        if match:
            parsed_headings.append(
                {"level": f"h{len(match.group(1))}", "text": match.group(2).strip()}
            )

    combined_links = list(
        dict.fromkeys(list(document.get("links", [])) + _extract_urls(internal_links))
    )
    plain_body = re.sub(r"^#{1,6}\s+", "", markdown_body, flags=re.MULTILINE)
    synthetic_doc = {
        "filename": document.get("filename", "case-study.md"),
        "title": meta_title or document.get("title", ""),
        "meta_description": meta_description or document.get("meta_description", ""),
        "url_slug": slug or document.get("url_slug", ""),
        "text": plain_body,
        "headings": parsed_headings,
        "links": combined_links,
        "word_count": len(re.findall(r"\b[\w'-]+\b", plain_body)),
    }
    post_score = check_seo(
        synthetic_doc,
        locked_facts=analysis.get("locked_facts", []),
        allow_text_rewrites=False,
    )

    json_ld = generate_json_ld(synthetic_doc, enhancement)
    publish_markdown = "\n".join(
        [
            "---",
            f'title: "{meta_title}"',
            f'description: "{meta_description}"',
            f'slug: "{slug}"',
            "---",
            "",
            markdown_body,
            "",
            "<!-- Structured Data (JSON-LD) -->",
            json_ld,
        ]
    )

    return {
        "publish_markdown": publish_markdown,
        "clean_body_markdown": markdown_body,
        "before_score": baseline.get("quality_score", 0),
        "after_score": post_score.get("quality_score", 0),
        "score_delta": post_score.get("quality_score", 0) - baseline.get("quality_score", 0),
        "applied_rewrites": applied_rewrites,
        "unmatched_rewrites": unmatched_rewrites,
        "word_count": synthetic_doc["word_count"],
    }


def _add_formatted_paragraph(doc: Any, text: str, style: str | None = None) -> None:
    paragraph = doc.add_paragraph(style=style) if style else doc.add_paragraph()
    for part in re.split(r"(\*\*[^*]+\*\*)", text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            run = paragraph.add_run(part[2:-2])
            run.bold = True
        else:
            paragraph.add_run(part)


def build_optimized_docx_bytes(
    optimized: dict[str, Any], enhancement: dict[str, Any]
) -> bytes:
    """Export the complete optimized case study as a formatted Word (.docx) file."""
    from docx import Document as DocxDocument

    doc = DocxDocument()
    doc.add_paragraph(f"Title: {enhancement.get('meta_title', '')}")
    doc.add_paragraph(f"Meta Description: {enhancement.get('meta_description', '')}")
    doc.add_paragraph(f"URL Slug: {enhancement.get('slug', '')}")
    doc.add_paragraph("")




    for block in re.split(r"\n\s*\n", optimized.get("clean_body_markdown", "").strip()):
        line = block.strip()
        if not line:
            continue
        if line.startswith("# "):
            doc.add_heading(line[2:].strip(), level=1)
        elif line.startswith("## "):
            doc.add_heading(line[3:].strip(), level=2)
        elif line.startswith("### "):
            doc.add_heading(line[4:].strip(), level=3)
        elif line.startswith("- "):
            for bullet in line.splitlines():
                _add_formatted_paragraph(
                    doc, bullet.lstrip("- ").strip(), style="List Bullet"
                )
        else:
            _add_formatted_paragraph(doc, line)

    buffer = BytesIO()
    doc.save(buffer)
    return buffer.getvalue()
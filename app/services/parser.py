"""Document extraction, PDF layout reconstruction, and bounded text slicing."""

from __future__ import annotations

import re
from collections import Counter
from pathlib import Path
from statistics import median
from typing import Any

from bs4 import BeautifulSoup

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".md", ".html", ".htm"}

_METADATA_PATTERNS = (
    (re.compile(r"^(?:meta\s+)?title\s*:\s*(.*)$", re.IGNORECASE), "title"),
    (
        re.compile(r"^(?:meta\s+)?description\s*:\s*(.*)$", re.IGNORECASE),
        "meta_description",
    ),
    (re.compile(r"^(?:url\s+)?slug\s*:\s*(.*)$", re.IGNORECASE), "url_slug"),
)
_STRIP_ONLY_PATTERNS = (
    re.compile(r"^SEO\s+METADATA(?:\s*[&/]\s*SEARCH\s+ARCHITECTURE|\s*\([^)]*\))?$", re.IGNORECASE),
    re.compile(r"^(?:primary|secondary|long[- ]tail)\s+keywords\s*:\s*.*$", re.IGNORECASE),
    re.compile(r"^Page\s+\d+\s+of\s+\d+$", re.IGNORECASE),
)


def _decode(data: bytes) -> str:
    return data.decode("utf-8-sig", errors="replace")


def candidate_facts(text: str, limit: int = 60) -> list[str]:
    """Capture high-signal numeric metrics while ignoring page numbers and list markers."""
    cleaned_text = re.sub(r"\bPage\s+\d+\s+of\s+\d+\b", " ", text, flags=re.IGNORECASE)
    cleaned_text = re.sub(r"(?m)^\s*\d{1,2}[.)]\s+", " ", cleaned_text)
    candidates = re.findall(
        r"(?<![\w.])(?:[$€£]\s?\d[\d,]*(?:\.\d+)?%?|\d[\d,.]*(?:\s?%|\s?(?:x|k|m|b|million|billion|ms|sec|min|hr|hours|days|gb|tb|mb)\b)|\d{2,}(?:,\d{3})*(?:\.\d+)?)(?![\w.])",
        cleaned_text,
        flags=re.IGNORECASE,
    )
    return list(dict.fromkeys(item.strip() for item in candidates if item.strip()))[:limit]


def _extract_metadata_from_blocks(
    blocks: list[str],
) -> tuple[list[str], str, str, str]:
    """Extract CMS metadata fields from text blocks and strip metadata headers from body."""
    title = ""
    meta_description = ""
    url_slug = ""
    kept_blocks: list[str] = []

    for block in blocks:
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        if not lines:
            continue
        remaining_lines: list[str] = []
        active_field: str | None = None

        for line in lines:
            if any(pat.match(line) for pat in _STRIP_ONLY_PATTERNS):
                active_field = None
                continue

            matched_meta = False
            for pattern, field in _METADATA_PATTERNS:
                match = pattern.match(line)
                if match:
                    value = match.group(1).strip()
                    if field == "title" and not title:
                        title = value
                    elif field == "meta_description" and not meta_description:
                        meta_description = value
                    elif field == "url_slug" and not url_slug:
                        url_slug = value
                    active_field = field
                    matched_meta = True
                    break
            if matched_meta:
                continue

            # Join wrapped continuation lines of multi-line Meta Description in PDFs
            if (
                active_field == "meta_description"
                and meta_description
                and len(meta_description) < 170
                and not line.endswith(":")
                and line[0].islower()
            ):
                meta_description = f"{meta_description} {line}".strip()
                continue

            active_field = None
            remaining_lines.append(line)

        if remaining_lines:
            kept_blocks.append("\n".join(remaining_lines))

    return kept_blocks, title, meta_description, url_slug


def _parse_pdf_bytes(data: bytes) -> tuple[str, list[dict[str, str]], list[str]]:
    """Extract PDF paragraphs, real font-sized headings, and URI links without page footers."""
    import pymupdf

    extracted_links: list[str] = []
    page_blocks: list[list[dict[str, Any]]] = []
    line_freq: Counter[str] = Counter()

    with pymupdf.open(stream=data, filetype="pdf") as document:
        for page in document:
            for link in page.get_links():
                uri = str(link.get("uri", "")).strip()
                if uri:
                    extracted_links.append(uri)

            page_height = float(page.rect.height or 800.0)
            blocks_for_page: list[dict[str, Any]] = []
            try:
                raw_dict = page.get_text("dict")
                raw_blocks = raw_dict.get("blocks", []) if isinstance(raw_dict, dict) else []
            except Exception:
                raw_blocks = []

            if raw_blocks:
                for block in raw_blocks:
                    if block.get("type") != 0:
                        continue
                    lines_text: list[str] = []
                    sizes: list[float] = []
                    bold_flags = 0
                    total_spans = 0
                    bbox = block.get("bbox", (0, 0, 0, 0))
                    y0 = float(bbox[1]) if len(bbox) >= 4 else 0.0
                    y1 = float(bbox[3]) if len(bbox) >= 4 else 0.0

                    for line in block.get("lines", []):
                        span_parts: list[str] = []
                        for span in line.get("spans", []):
                            span_txt = str(span.get("text", ""))
                            if span_txt.strip():
                                span_parts.append(span_txt)
                                sizes.append(float(span.get("size", 11.0)))
                                total_spans += 1
                                if int(span.get("flags", 0)) & 16:
                                    bold_flags += 1
                        joined_line = re.sub(r"\s+", " ", "".join(span_parts)).strip()
                        if joined_line:
                            lines_text.append(joined_line)
                            if y0 < page_height * 0.10 or y1 > page_height * 0.90:
                                line_freq[joined_line.casefold()] += 1

                    if lines_text:
                        blocks_for_page.append(
                            {
                                "lines": lines_text,
                                "max_size": max(sizes) if sizes else 11.0,
                                "avg_size": (sum(sizes) / len(sizes)) if sizes else 11.0,
                                "is_bold": total_spans > 0 and (bold_flags / total_spans) >= 0.6,
                                "y0": y0,
                                "y1": y1,
                                "page_height": page_height,
                            }
                        )
            else:
                fallback_text = str(page.get_text("text"))
                for para in re.split(r"\n\s*\n", fallback_text):
                    lines_text = [ln.strip() for ln in para.splitlines() if ln.strip()]
                    if lines_text:
                        blocks_for_page.append(
                            {
                                "lines": lines_text,
                                "max_size": 11.0,
                                "avg_size": 11.0,
                                "is_bold": False,
                                "y0": 200.0,
                                "y1": 220.0,
                                "page_height": page_height,
                            }
                        )
            page_blocks.append(blocks_for_page)

    repeated_margin_lines = {txt for txt, count in line_freq.items() if count >= 2}
    all_sizes = [
        blk["avg_size"]
        for p_blks in page_blocks
        for blk in p_blks
        if len(" ".join(blk["lines"])) > 25
    ]
    body_size = float(median(all_sizes)) if all_sizes else 11.0

    paragraphs: list[str] = []
    headings: list[dict[str, str]] = []
    seen_h1 = False

    for p_blks in page_blocks:
        for blk in p_blks:
            kept_lines = [
                ln
                for ln in blk["lines"]
                if ln.casefold() not in repeated_margin_lines
                and not re.fullmatch(r"Page\s+\d+\s+of\s+\d+", ln, re.IGNORECASE)
            ]
            if not kept_lines:
                continue

            joined = re.sub(r"\s+", " ", " ".join(kept_lines)).strip()
            size_ratio = blk["max_size"] / max(6.0, body_size)
            is_short_heading = (
                len(joined) <= 145
                and len(joined.split()) <= 18
                and not joined.endswith((".", "!", "?", ";"))
                and ":" not in joined.split()[0]
            )

            if is_short_heading and size_ratio >= 1.42 and not seen_h1:
                headings.append({"level": "h1", "text": joined})
                seen_h1 = True
                paragraphs.append(joined)
            elif is_short_heading and (
                size_ratio >= 1.16
                or (blk["is_bold"] and size_ratio >= 1.03 and len(kept_lines) <= 2)
            ):
                level = "h2" if size_ratio >= 1.16 else "h3"
                headings.append({"level": level, "text": joined})
                paragraphs.append(joined)
            else:
                paragraphs.append(joined)

    return "\n\n".join(paragraphs), headings, list(dict.fromkeys(extracted_links))


def parse_document(filename: str, data: bytes) -> dict[str, Any]:
    """Extract plain text and basic on-page structure from an uploaded document."""
    extension = Path(filename).suffix.lower()
    if extension not in SUPPORTED_EXTENSIONS:
        raise ValueError(f"Unsupported file type: {extension or 'no extension'}")

    title = ""
    meta_description = ""
    url_slug = ""
    links: list[str] = []
    headings: list[dict[str, str]] = []

    if extension == ".pdf":
        text, headings, links = _parse_pdf_bytes(data)
    elif extension == ".docx":
        from io import BytesIO

        from docx import Document
        from docx.oxml.text.paragraph import CT_P
        from docx.text.paragraph import Paragraph

        document = Document(BytesIO(data))
        links = list(
            dict.fromkeys(
                str(relationship.target_ref).strip()
                for relationship in document.part.rels.values()
                if relationship.reltype.endswith("/hyperlink")
                and str(relationship.target_ref).strip()
            )
        )
        paragraphs: list[str] = []
        for element in document._element.body.iter():
            if not isinstance(element, CT_P):
                continue
            paragraph = Paragraph(element, document)
            value = paragraph.text.strip()
            if not value:
                continue
            paragraphs.append(value)
            style = getattr(paragraph.style, "name", "") or ""
            if style.lower().startswith("heading"):
                match = re.search(r"(\d+)", style)
                level = min(int(match.group(1)), 6) if match else 2
                headings.append({"level": f"h{level}", "text": value})
        text = "\n\n".join(paragraphs)
    elif extension in {".html", ".htm"}:
        soup = BeautifulSoup(_decode(data), "html.parser")
        title = soup.title.get_text(" ", strip=True) if soup.title else ""
        description = soup.find("meta", attrs={"name": re.compile("^description$", re.I)})
        if description:
            meta_description = str(description.get("content", "")).strip()
        for tag in soup.find_all(re.compile(r"^h[1-6]$")):
            heading = tag.get_text(" ", strip=True)
            if heading:
                headings.append({"level": tag.name.lower(), "text": heading})
        links = list(
            dict.fromkeys(
                str(tag.get("href", "")).strip()
                for tag in soup.find_all("a", href=True)
                if str(tag.get("href", "")).strip()
            )
        )
        for element in soup(["script", "style", "noscript", "svg"]):
            element.decompose()
        text = soup.get_text("\n\n", strip=True)
    else:
        raw = _decode(data)
        if extension == ".md":
            for line in raw.splitlines():
                match = re.match(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$", line)
                if match:
                    headings.append(
                        {"level": f"h{len(match.group(1))}", "text": match.group(2)}
                    )
            links = list(dict.fromkeys(re.findall(r"\[[^\]]+\]\(([^)]+)\)", raw)))
            text = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", raw)
            text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
            text = re.sub(r"^\s{0,3}#{1,6}\s*", "", text, flags=re.MULTILINE)
            text = re.sub(r"[*_`~]", "", text)
        else:
            text = raw

    raw_blocks = [part.strip() for part in re.split(r"\n\s*\n", text) if part.strip()]
    cleaned_blocks, extracted_title, extracted_desc, extracted_slug = _extract_metadata_from_blocks(
        raw_blocks
    )
    title = title or extracted_title
    meta_description = meta_description or extracted_desc
    url_slug = url_slug or extracted_slug
    text = "\n\n".join(cleaned_blocks)
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()

    # Filter out any metadata headings that were stripped from body
    stripped_heading_tokens = (
        "seo metadata",
        "meta title:",
        "meta description:",
        "url slug:",
        "primary keywords:",
        "secondary keywords:",
    )
    headings = [
        h
        for h in headings
        if not any(h.get("text", "").lower().startswith(tok) for tok in stripped_heading_tokens)
    ]

    if not headings:
        for block in cleaned_blocks:
            candidate = re.sub(r"\s+", " ", block).strip()
            if (
                candidate
                and len(candidate) <= 110
                and len(candidate.split()) <= 14
                and not candidate.endswith((".", "!", "?", ",", ";", ":"))
                and not re.match(r"^[-*•\d]+[.)]\s", candidate)
            ):
                level = "h1" if not headings else "h2"
                headings.append({"level": level, "text": candidate})
            if len(headings) >= 20:
                break

    return {
        "filename": filename,
        "text": text,
        "title": title,
        "meta_description": meta_description,
        "url_slug": url_slug,
        "headings": headings,
        "links": links,
        "word_count": len(re.findall(r"\b[\w'-]+\b", text)),
    }


def _middle_metric_excerpts(words: list[str], limit: int = 5) -> list[str]:
    """Extract compact middle-section sentences containing quantified outcomes."""
    if len(words) <= 450:
        return []
    middle_text = " ".join(words[250:-200])
    excerpts: list[str] = []
    for sentence in re.split(r"(?<=[.!?])\s+", middle_text):
        cleaned = sentence.strip()
        if not cleaned or not candidate_facts(cleaned, limit=1):
            continue
        snippet = " ".join(cleaned.split()[:32])
        excerpts.append(snippet)
        if len(excerpts) >= limit:
            break
    return excerpts


def slice_for_llm(
    document: dict[str, Any], locked_facts: list[str] | None = None
) -> dict[str, Any]:
    """Return bounded, non-overlapping content slices plus middle metric context."""
    words = document.get("text", "").split()
    headings = document.get("headings", [])
    if len(words) <= 250:
        intro = " ".join(words)
        tail = ""
    elif len(words) <= 450:
        intro = " ".join(words[:250])
        tail = " ".join(words[250:])
    else:
        intro = " ".join(words[:250])
        tail = " ".join(words[-200:])

    return {
        "headings": headings[:15],
        "intro": intro,
        "tail": tail,
        "metric_excerpts": _middle_metric_excerpts(words),
        "locked_facts": (locked_facts or [])[:60],
    }
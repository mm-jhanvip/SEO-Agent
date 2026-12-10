"""Document extraction and bounded text slicing."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from bs4 import BeautifulSoup

SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".md", ".html", ".htm"}


def _decode(data: bytes) -> str:
    return data.decode("utf-8-sig", errors="replace")


def candidate_facts(text: str, limit: int = 60) -> list[str]:
    """Capture exact numeric strings as a conservative first-pass fact lock."""
    candidates = re.findall(
        r"(?<![\w])(?:[$€£]\s?\d[\d,]*(?:\.\d+)?%?|\d[\d,.]*(?:\s?%|\s?(?:x|k|m|b|million|billion))?)(?![\w])",
        text,
        flags=re.IGNORECASE,
    )
    return list(dict.fromkeys(item.strip() for item in candidates if item.strip()))[:limit]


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
        import pymupdf

        pages_text: list[str] = []
        extracted_links: list[str] = []
        with pymupdf.open(stream=data, filetype="pdf") as document:
            for page in document:
                pages_text.append(str(page.get_text("text")))
                for link in page.get_links():
                    uri = str(link.get("uri", "")).strip()
                    if uri:
                        extracted_links.append(uri)
        text = "\n".join(pages_text)
        links = list(dict.fromkeys(extracted_links))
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
        paragraphs = []
        metadata_patterns = (
            (re.compile(r"^(?:meta\s+)?title\s*:\s*(.*)$", re.IGNORECASE), "title"),
            (
                re.compile(r"^(?:meta\s+)?description\s*:\s*(.*)$", re.IGNORECASE),
                "meta_description",
            ),
            (re.compile(r"^(?:url\s+)?slug\s*:\s*(.*)$", re.IGNORECASE), "url_slug"),
        )
        for element in document._element.body.iter():
            if not isinstance(element, CT_P):
                continue
            paragraph = Paragraph(element, document)
            value = paragraph.text.strip()
            if not value:
                continue
            if re.fullmatch(r"SEO\s+Metadata(?:\s*\([^)]*\))?", value, re.IGNORECASE):
                continue
            metadata_match = next(
                (
                    (match, field)
                    for pattern, field in metadata_patterns
                    if (match := pattern.match(value))
                ),
                None,
            )
            if metadata_match:
                match, field = metadata_match
                if field == "title" and not title:
                    title = match.group(1).strip()
                elif field == "meta_description" and not meta_description:
                    meta_description = match.group(1).strip()
                elif field == "url_slug" and not url_slug:
                    url_slug = match.group(1).strip()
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
        text = soup.get_text("\n", strip=True)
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

    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    if not headings:
        for line in text.splitlines():
            candidate = line.strip()
            if (
                candidate
                and len(candidate) <= 90
                and len(candidate.split()) <= 10
                and not candidate.endswith((".", "!", "?", ",", ";", ":"))
                and not re.match(r"^[-*•\d]+[.)]\s", candidate)
            ):
                headings.append({"level": "h2", "text": candidate})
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
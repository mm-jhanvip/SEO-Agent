"""Case-study promo video prompt builder, free local MP4 renderer, and Veo client."""

from __future__ import annotations

import os
import tempfile
import textwrap
import time
from pathlib import Path
from typing import Any

import imageio.v3 as iio
import numpy as np
from dotenv import load_dotenv
from PIL import Image, ImageDraw, ImageFont


def build_case_study_video_brief(
    document: dict[str, Any],
    analysis: dict[str, Any],
    enhancement: dict[str, Any],
) -> dict[str, Any]:
    """Build a deterministic storyboard and AI video prompt from case-study outputs."""
    headline = (
        str(enhancement.get("h1_suggestion", "")).strip()
        or str(document.get("title", "")).strip()
        or "B2B Case Study"
    )
    description = (
        str(enhancement.get("meta_description", "")).strip()
        or str(document.get("meta_description", "")).strip()
        or " ".join(str(document.get("text", "")).split()[:30])
    )
    facts = [str(f).strip() for f in analysis.get("locked_facts", []) if str(f).strip()][:4]
    keywords = [str(k).strip() for k in analysis.get("primary_keywords", []) if str(k).strip()][:3]
    cta = (
        str(enhancement.get("cta", "")).strip()
        or "Explore how this approach can support your team."
    )

    topic_phrase = ", ".join(keywords) if keywords else headline
    metrics_phrase = f"Highlighting verified metrics ({', '.join(facts)}). " if facts else ""
    veo_prompt = (
        f"Clean, modern B2B technology documentary motion graphic about {topic_phrase}. "
        f"Visualizing the story: {description} "
        f"{metrics_phrase}"
        "Sleek dark-slate and electric-blue corporate aesthetic, smooth subtle camera glide, "
        "crisp abstract data-flow visuals, high contrast, professional lighting, no gibberish text."
    )

    slides = [
        {
            "badge": "CASE STUDY SPOTLIGHT",
            "title": headline,
            "body": description,
        },
        {
            "badge": "VERIFIED IMPACT & OUTCOMES",
            "title": "Key Metrics & Focus Areas",
            "body": (
                " • ".join(facts)
                if facts
                else "Documented implementation, workflow improvements, and measurable B2B outcomes."
            ),
        },
        {
            "badge": "TAKEAWAY",
            "title": "Ready to Apply These Lessons?",
            "body": cta,
        },
    ]

    return {
        "headline": headline,
        "description": description,
        "veo_prompt": veo_prompt,
        "slides": slides,
    }


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        ["DejaVuSans-Bold.ttf", "arialbd.ttf", "Arial Bold.ttf"]
        if bold
        else ["DejaVuSans.ttf", "arial.ttf", "Arial.ttf"]
    )
    for name in candidates:
        try:
            return ImageFont.truetype(name, size=size)
        except OSError:
            continue
    return ImageFont.load_default()


def render_free_summary_video(
    brief: dict[str, Any],
    aspect_ratio: str = "16:9",
    seconds_per_slide: int = 4,
    fps: int = 12,
) -> bytes:
    """Render a local 3-slide MP4 promo video from the case study summary."""
    width, height = (1280, 720) if aspect_ratio == "16:9" else (720, 1280)
    margin = int(width * 0.08)
    wrap_chars = 46 if aspect_ratio == "16:9" else 28

    badge_font = _load_font(max(20, int(height * 0.028)), bold=True)
    title_font = _load_font(max(32, int(height * 0.052)), bold=True)
    body_font = _load_font(max(22, int(height * 0.033)), bold=False)

    frames: list[np.ndarray] = []
    slides = brief.get("slides", [])
    total_slides = max(1, len(slides))

    for slide_idx, slide in enumerate(slides, start=1):
        img = Image.new("RGB", (width, height), color=(15, 23, 42))
        draw = ImageDraw.Draw(img)

        # Accent header bar and footer progress bar
        draw.rectangle([0, 0, width, 10], fill=(56, 189, 248))
        progress_w = int(width * (slide_idx / total_slides))
        draw.rectangle([0, height - 10, progress_w, height], fill=(56, 189, 248))

        y = int(height * 0.16)
        draw.text((margin, y), str(slide.get("badge", "")), font=badge_font, fill=(56, 189, 248))
        y += int(height * 0.08)

        title_lines = textwrap.wrap(str(slide.get("title", "")), width=max(18, wrap_chars - 8))[:3]
        for line in title_lines:
            draw.text((margin, y), line, font=title_font, fill=(248, 250, 252))
            y += int(height * 0.075)

        y += int(height * 0.04)
        body_lines = textwrap.wrap(str(slide.get("body", "")), width=wrap_chars)[:6]
        for line in body_lines:
            draw.text((margin, y), line, font=body_font, fill=(203, 213, 225))
            y += int(height * 0.052)

        frame_array = np.asarray(img, dtype=np.uint8)
        for _ in range(seconds_per_slide * fps):
            frames.append(frame_array)

    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        iio.imwrite(tmp_path, np.stack(frames, axis=0), fps=fps)
        return tmp_path.read_bytes()
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


def _resolve_gemini_api_key() -> str:
    project_root = Path(__file__).resolve().parents[2]
    load_dotenv(project_root / ".env")
    try:
        from streamlit import secrets
        from streamlit.errors import StreamlitSecretNotFoundError

        try:
            secret_val = str(
                secrets.get("GEMINI_API_KEY", "") or secrets.get("GOOGLE_API_KEY", "")
            ).strip()
            if secret_val:
                return secret_val
        except StreamlitSecretNotFoundError:
            pass
    except Exception:
        pass
    return (
        os.getenv("GEMINI_API_KEY", "").strip()
        or os.getenv("GOOGLE_API_KEY", "").strip()
    )


def generate_veo_video(
    prompt: str,
    aspect_ratio: str = "16:9",
    model: str | None = None,
    poll_interval: int = 8,
    max_wait_seconds: int = 240,
) -> bytes:
    """Generate an AI video via Google Veo using the configured Gemini API key."""
    api_key = _resolve_gemini_api_key()
    if not api_key:
        raise ValueError("Set GEMINI_API_KEY or GOOGLE_API_KEY in .env or Streamlit Secrets.")

    from google import genai
    from google.genai import types

    veo_model = model or os.getenv("VEO_MODEL", "veo-3.1-generate-preview").strip()
    client = genai.Client(api_key=api_key)
    operation = client.models.generate_videos(
        model=veo_model,
        prompt=prompt,
        config=types.GenerateVideosConfig(aspect_ratio=aspect_ratio),
    )

    elapsed = 0
    while not operation.done:
        if elapsed >= max_wait_seconds:
            raise TimeoutError(f"Veo video generation exceeded {max_wait_seconds}s timeout.")
        time.sleep(poll_interval)
        elapsed += poll_interval
        operation = client.operations.get(operation)

    if getattr(operation, "error", None):
        raise RuntimeError(f"Veo generation error: {operation.error}")

    response = getattr(operation, "response", None) or getattr(operation, "result", None)
    videos = getattr(response, "generated_videos", None) or []
    if not videos or not getattr(videos[0], "video", None):
        raise RuntimeError("Veo returned no video output.")

    video_ref = videos[0].video
    assert video_ref is not None
    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        client.files.download(file=video_ref, destination=str(tmp_path))
        return tmp_path.read_bytes()
    finally:
        if tmp_path.exists():
            tmp_path.unlink()
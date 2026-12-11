"""Case-study motion-graphic video renderer, neural voiceover, and Veo client."""

from __future__ import annotations

import asyncio
import importlib
import os
import re
import subprocess
import tempfile
import textwrap
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import imageio.v3 as iio
import numpy as np
from dotenv import load_dotenv
from PIL import Image, ImageDraw, ImageFont


def _extract_metric_cards(
    source_text: str, locked_facts: list[str], limit: int = 3
) -> list[dict[str, str]]:
    """Pair verified numeric facts with short context labels from the source text."""
    sentences = [
        re.sub(r"\s+", " ", s).strip()
        for s in re.split(r"(?<=[.!?])\s+", source_text)
        if s.strip()
    ]
    cards: list[dict[str, str]] = []
    seen_values: set[str] = set()

    for raw_fact in locked_facts:
        fact = str(raw_fact).strip()
        if not fact or fact in seen_values:
            continue
        if not re.search(r"[%$€£xX]|\d{2,}", fact):
            continue

        label = "Verified project benchmark"
        for sentence in sentences:
            if re.search(r"(?<!\w)" + re.escape(fact) + r"(?!\w)", sentence):
                cleaned = re.sub(
                    r"(?<!\w)" + re.escape(fact) + r"(?!\w)", "", sentence, count=1
                )
                cleaned = re.sub(
                    r"^(?:by|to|of|in|over|within|across|up to|nearly|almost|around)\s+",
                    "",
                    cleaned.strip(" ,;:-"),
                    flags=re.IGNORECASE,
                )
                words = [w for w in cleaned.split() if w]
                if len(words) >= 2:
                    snippet = " ".join(words[:7]).rstrip(".,;:")
                    label = snippet[0].upper() + snippet[1:]
                break

        seen_values.add(fact)
        cards.append({"value": fact, "label": label})
        if len(cards) >= limit:
            break

    return cards


def _extract_challenge_summary(source_text: str, fallback_desc: str) -> str:
    """Pull a concise problem/challenge statement from the opening paragraphs."""
    sentences = [
        re.sub(r"\s+", " ", s).strip()
        for s in re.split(r"(?<=[.!?])\s+", source_text)
        if 35 <= len(s.strip()) <= 220
    ]
    challenge_markers = (
        "challenge", "problem", "legacy", "manual", "bottleneck",
        "slow", "struggled", "needed", "limited", "costly", "complex",
    )
    for sentence in sentences[:10]:
        if any(marker in sentence.lower() for marker in challenge_markers):
            return sentence
    if len(sentences) >= 2:
        return sentences[1]
    return fallback_desc


def build_case_study_video_brief(
    document: dict[str, Any],
    analysis: dict[str, Any],
    enhancement: dict[str, Any],
) -> dict[str, Any]:
    """Build a 4-scene storyboard, voiceover script, and AI video prompt."""
    source_text = str(document.get("text", ""))
    headline = (
        str(enhancement.get("h1_suggestion", "")).strip()
        or str(document.get("title", "")).strip()
        or "B2B Case Study"
    )
    description = (
        str(enhancement.get("meta_description", "")).strip()
        or str(document.get("meta_description", "")).strip()
        or " ".join(source_text.split()[:28])
    )
    facts = [str(f).strip() for f in analysis.get("locked_facts", []) if str(f).strip()]
    keywords = [str(k).strip() for k in analysis.get("primary_keywords", []) if str(k).strip()][:3]
    cta = (
        str(enhancement.get("cta", "")).strip()
        or "Explore how this approach can support your team."
    )

    metric_cards = _extract_metric_cards(source_text, facts, limit=3)
    challenge_text = _extract_challenge_summary(source_text, description)

    topic_phrase = ", ".join(keywords) if keywords else headline
    metrics_phrase = (
        f"Highlighting verified metrics ({', '.join(c['value'] for c in metric_cards)}). "
        if metric_cards
        else ""
    )
    veo_prompt = (
        f"Clean, modern B2B technology documentary motion graphic about {topic_phrase}. "
        f"Visualizing the story: {description} "
        f"{metrics_phrase}"
        "Sleek dark-slate and electric-blue corporate aesthetic, smooth subtle camera glide, "
        "crisp abstract data-flow visuals, high contrast, professional lighting, no gibberish text."
    )

    metric_narration = (
        "Key verified outcomes include "
        + ", ".join(f"{c['value']} {c['label'].lower()}" for c in metric_cards)
        + "."
        if metric_cards
        else "The solution delivered measurable efficiency and workflow improvements across the organization."
    )

    scenes: list[dict[str, Any]] = [
        {
            "type": "hero",
            "badge": "CASE STUDY SPOTLIGHT",
            "title": headline,
            "body": description,
            "cards": [],
            "narration": f"{headline}. {description}",
        },
        {
            "type": "challenge",
            "badge": "THE CHALLENGE & CONTEXT",
            "title": "Why Transformation Was Needed",
            "body": challenge_text,
            "cards": [],
            "narration": f"The core challenge: {challenge_text}",
        },
        {
            "type": "metrics",
            "badge": "VERIFIED IMPACT & RESULTS",
            "title": "Measurable Business Outcomes",
            "body": (
                "Documented implementation results and operational gains."
                if not metric_cards
                else ""
            ),
            "cards": metric_cards,
            "narration": metric_narration,
        },
        {
            "type": "cta",
            "badge": "KEY TAKEAWAY",
            "title": "Ready to Apply These Lessons?",
            "body": cta,
            "cards": [],
            "narration": cta,
        },
    ]

    return {
        "headline": headline,
        "description": description,
        "veo_prompt": veo_prompt,
        "scenes": scenes,
    }


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        ["segoeuib.ttf", "DejaVuSans-Bold.ttf", "arialbd.ttf", "LiberationSans-Bold.ttf"]
        if bold
        else ["segoeui.ttf", "DejaVuSans.ttf", "arial.ttf", "LiberationSans-Regular.ttf"]
    )
    for name in candidates:
        try:
            return ImageFont.truetype(name, size=size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _ease_out_cubic(t: float) -> float:
    clamped = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - clamped) ** 3


def _build_base_canvas(width: int, height: int, phase: float) -> Image.Image:
    """Create a dark-slate gradient background with subtle grid and drifting glow."""
    y_grad = np.linspace(0.0, 1.0, height, dtype=np.float32)[:, None]
    r = (10 + y_grad * 8).astype(np.uint8)
    g = (15 + y_grad * 12).astype(np.uint8)
    b = (28 + y_grad * 18).astype(np.uint8)
    bg = np.dstack(
        [
            np.broadcast_to(r, (height, width)),
            np.broadcast_to(g, (height, width)),
            np.broadcast_to(b, (height, width)),
        ]
    )
    img = Image.fromarray(bg, mode="RGB").convert("RGBA")
    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    step = max(48, width // 22)
    for gx in range(0, width, step):
        draw.line([(gx, 0), (gx, height)], fill=(148, 163, 184, 14), width=1)
    for gy in range(0, height, step):
        draw.line([(0, gy), (width, gy)], fill=(148, 163, 184, 14), width=1)

    cx = int(width * (0.78 + 0.06 * np.sin(phase * np.pi)))
    cy = int(height * (0.24 + 0.05 * np.cos(phase * np.pi)))
    radius = int(min(width, height) * 0.42)
    for ring in range(6, 0, -1):
        rr = int(radius * (ring / 6))
        alpha = int(16 * (1 - ring / 7))
        draw.ellipse(
            [cx - rr, cy - rr, cx + rr, cy + rr],
            fill=(56, 189, 248, max(2, alpha)),
        )

    return Image.alpha_composite(img, overlay).convert("RGB")


def _render_scene_frame(
    scene: dict[str, Any],
    scene_idx: int,
    total_scenes: int,
    frame_idx: int,
    total_frames: int,
    width: int,
    height: int,
    is_portrait: bool,
) -> np.ndarray:
    phase = (scene_idx + frame_idx / max(1, total_frames)) / max(1, total_scenes)
    img = _build_base_canvas(width, height, phase)
    draw = ImageDraw.Draw(img)

    margin = int(width * 0.075)
    content_w = width - (margin * 2)

    badge_font = _load_font(max(18, int(height * 0.025)), bold=True)
    title_font = _load_font(max(30, int(height * (0.044 if is_portrait else 0.052))), bold=True)
    body_font = _load_font(max(20, int(height * (0.027 if is_portrait else 0.032))), bold=False)
    kpi_val_font = _load_font(max(34, int(height * (0.048 if is_portrait else 0.058))), bold=True)
    kpi_lbl_size = max(17, int(height * (0.022 if is_portrait else 0.025)))
    kpi_lbl_font = _load_font(kpi_lbl_size, bold=False)

    draw.rectangle([0, 0, width, 6], fill=(56, 189, 248))
    overall_progress = ((scene_idx - 1) + (frame_idx / max(1, total_frames))) / max(1, total_scenes)
    draw.rectangle([0, height - 8, int(width * overall_progress), height], fill=(56, 189, 248))

    badge_ease = _ease_out_cubic(frame_idx / 10.0)
    title_ease = _ease_out_cubic((frame_idx - 3) / 12.0)
    body_ease = _ease_out_cubic((frame_idx - 7) / 14.0)

    y = int(height * (0.11 if is_portrait else 0.14))

    badge_text = str(scene.get("badge", "")).upper()
    badge_y = y + int(18 * (1.0 - badge_ease))
    bbox = draw.textbbox((0, 0), badge_text, font=badge_font)
    pill_w = (bbox[2] - bbox[0]) + 28
    pill_h = (bbox[3] - bbox[1]) + 14
    draw.rounded_rectangle(
        [margin, badge_y, margin + pill_w, badge_y + pill_h],
        radius=pill_h // 2,
        fill=(14, 116, 144),
        outline=(56, 189, 248),
        width=2,
    )
    draw.text((margin + 14, badge_y + 5), badge_text, font=badge_font, fill=(224, 242, 254))
    y += pill_h + int(height * 0.045)

    title_wrap = 24 if is_portrait else 38
    title_lines = textwrap.wrap(str(scene.get("title", "")), width=title_wrap)[:3]
    title_y = y + int(24 * (1.0 - title_ease))
    for line in title_lines:
        draw.text((margin, title_y), line, font=title_font, fill=(248, 250, 252))
        title_y += int(height * (0.058 if is_portrait else 0.072))
    y = title_y + int(height * 0.025)

    cards = scene.get("cards") or []
    if cards:
        num_cards = len(cards)
        if is_portrait:
            card_w = content_w
            card_h = int(height * 0.15)
            gap = int(height * 0.022)
        else:
            gap = int(width * 0.022)
            card_w = (content_w - gap * (num_cards - 1)) // num_cards
            card_h = int(height * 0.34)

        for idx, card in enumerate(cards):
            card_ease = _ease_out_cubic((frame_idx - (8 + idx * 4)) / 12.0)
            slide_offset = int(28 * (1.0 - card_ease))
            if is_portrait:
                cx1 = margin
                cy1 = y + idx * (card_h + gap) + slide_offset
            else:
                cx1 = margin + idx * (card_w + gap)
                cy1 = y + slide_offset
            cx2 = cx1 + card_w
            cy2 = cy1 + card_h

            draw.rounded_rectangle(
                [cx1, cy1, cx2, cy2],
                radius=16,
                fill=(20, 30, 51),
                outline=(56, 189, 248),
                width=2,
            )
            pad = 22
            draw.text(
                (cx1 + pad, cy1 + pad),
                str(card.get("value", "")),
                font=kpi_val_font,
                fill=(56, 189, 248),
            )
            lbl_wrap = max(16, int((card_w - pad * 2) / max(10, kpi_lbl_size * 0.56)))
            lbl_lines = textwrap.wrap(str(card.get("label", "")), width=lbl_wrap)[:3]
            ly = cy1 + pad + int(height * (0.062 if is_portrait else 0.082))
            for l_line in lbl_lines:
                draw.text((cx1 + pad, ly), l_line, font=kpi_lbl_font, fill=(226, 232, 240))
                ly += int(height * 0.034)
    else:
        body_text = str(scene.get("body", "")).strip()
        if body_text:
            body_wrap = 32 if is_portrait else 54
            body_lines = textwrap.wrap(body_text, width=body_wrap)[:5]
            body_y = y + int(22 * (1.0 - body_ease))
            if scene.get("type") == "cta":
                box_h = len(body_lines) * int(height * 0.048) + 40
                draw.rounded_rectangle(
                    [margin, body_y - 14, margin + content_w, body_y - 14 + box_h],
                    radius=16,
                    fill=(15, 39, 68),
                    outline=(56, 189, 248),
                    width=2,
                )
                text_x = margin + 24
                body_y += 6
            else:
                text_x = margin

            for line in body_lines:
                draw.text((text_x, body_y), line, font=body_font, fill=(203, 213, 225))
                body_y += int(height * (0.042 if is_portrait else 0.048))

    return np.asarray(img, dtype=np.uint8)


def _run_async(coro: Any) -> Any:
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    with ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(lambda: asyncio.run(coro)).result()


def _media_duration_seconds(ffmpeg_exe: str, media_path: Path) -> float:
    proc = subprocess.run(
        [ffmpeg_exe, "-i", str(media_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", proc.stderr)
    if not match:
        return 4.0
    hours, minutes, seconds = match.groups()
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


def _synthesize_scene_audios(
    scenes: list[dict[str, Any]], voice: str, work_dir: Path, ffmpeg_exe: str
) -> list[tuple[Path, float]]:
    edge_tts = importlib.import_module("edge_tts")
    results: list[tuple[Path, float]] = []

    async def _save_all() -> None:
        for idx, scene in enumerate(scenes):
            raw_mp3 = work_dir / f"raw_{idx}.mp3"
            text = str(scene.get("narration") or scene.get("title") or "").strip()
            communicate = edge_tts.Communicate(text, voice)
            await communicate.save(str(raw_mp3))

    _run_async(_save_all())

    for idx in range(len(scenes)):
        raw_mp3 = work_dir / f"raw_{idx}.mp3"
        padded_mp3 = work_dir / f"padded_{idx}.mp3"
        spoken_dur = _media_duration_seconds(ffmpeg_exe, raw_mp3)
        target_dur = max(3.6, round(spoken_dur + 0.65, 2))
        subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-i",
                str(raw_mp3),
                "-af",
                f"apad=whole_dur={target_dur}",
                "-c:a",
                "libmp3lame",
                "-q:a",
                "4",
                str(padded_mp3),
            ],
            capture_output=True,
            check=True,
        )
        results.append((padded_mp3, target_dur))
    return results


def render_free_summary_video(
    brief: dict[str, Any],
    aspect_ratio: str = "16:9",
    voice: str = "en-US-AndrewNeural",
    fps: int = 24,
) -> tuple[bytes, str]:
    """Render an animated 24 FPS MP4 promo video with optional free neural voiceover."""
    is_portrait = aspect_ratio == "9:16"
    width, height = (720, 1280) if is_portrait else (1280, 720)
    scenes = brief.get("scenes", [])
    if not scenes:
        raise ValueError("No storyboard scenes available to render.")

    imageio_ffmpeg = importlib.import_module("imageio_ffmpeg")
    ffmpeg_exe = str(imageio_ffmpeg.get_ffmpeg_exe())

    with tempfile.TemporaryDirectory() as tmp_dir_str:
        work_dir = Path(tmp_dir_str)
        audio_tracks: list[tuple[Path, float]] = []
        audio_note = "Silent motion graphics"

        if voice and voice != "None":
            try:
                audio_tracks = _synthesize_scene_audios(scenes, voice, work_dir, ffmpeg_exe)
                audio_note = f"Narrated with {voice}"
            except Exception as exc:
                audio_tracks = []
                audio_note = f"Silent motion graphics (voiceover skipped: {type(exc).__name__})"

        scene_clips: list[list[np.ndarray]] = []
        total_scenes = len(scenes)
        for idx, scene in enumerate(scenes, start=1):
            duration = audio_tracks[idx - 1][1] if idx - 1 < len(audio_tracks) else 4.0
            frame_count = max(fps * 2, int(round(duration * fps)))
            frames = [
                _render_scene_frame(
                    scene,
                    idx,
                    total_scenes,
                    f_idx,
                    frame_count,
                    width,
                    height,
                    is_portrait,
                )
                for f_idx in range(frame_count)
            ]
            scene_clips.append(frames)

        fade_len = min(8, fps // 3)
        final_frames: list[np.ndarray] = []
        for idx, clip in enumerate(scene_clips):
            if idx == 0:
                final_frames.extend(clip)
                continue
            prev_tail = final_frames[-fade_len:]
            curr_head = clip[:fade_len]
            blended: list[np.ndarray] = []
            for step in range(fade_len):
                alpha = (step + 1) / (fade_len + 1)
                mix = (
                    prev_tail[step].astype(np.float32) * (1.0 - alpha)
                    + curr_head[step].astype(np.float32) * alpha
                ).astype(np.uint8)
                blended.append(mix)
            final_frames = final_frames[:-fade_len] + blended + clip[fade_len:]

        silent_mp4 = work_dir / "silent.mp4"
        iio.imwrite(silent_mp4, np.stack(final_frames, axis=0), fps=fps)

        if not audio_tracks:
            return silent_mp4.read_bytes(), audio_note

        concat_list = work_dir / "concat.txt"
        concat_list.write_text(
            "\n".join(f"file '{track_path.as_posix()}'" for track_path, _ in audio_tracks),
            encoding="utf-8",
        )
        full_audio = work_dir / "narration.mp3"
        subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_list),
                "-c",
                "copy",
                str(full_audio),
            ],
            capture_output=True,
            check=True,
        )
        final_mp4 = work_dir / "final.mp4"
        subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-i",
                str(silent_mp4),
                "-i",
                str(full_audio),
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-shortest",
                str(final_mp4),
            ],
            capture_output=True,
            check=True,
        )
        return final_mp4.read_bytes(), audio_note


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
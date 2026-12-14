"""Streamlit workspace for SEO review, recommended copy, full assembly, and video promo."""

from __future__ import annotations

import difflib
import hashlib
import html
import re
from typing import Any

import streamlit as st

from app.graph.workflow import seo_workflow
from app.services.assembler import build_optimized_case_study, build_optimized_docx_bytes
from app.services.parser import SUPPORTED_EXTENSIONS
from app.services.scorer import generate_json_ld
from app.services.video_maker import (
    build_case_study_video_brief,
    generate_veo_video,
    render_free_summary_video,
)

SEO_CATEGORIES = ("Content", "Metadata", "Structure", "Readability", "Links")


def _render_anchor(anchor: str) -> None:
    st.markdown(f'<div id="{anchor}"></div>', unsafe_allow_html=True)


def _file_cache_key(filename: str, file_bytes: bytes) -> str:
    digest = hashlib.sha256(file_bytes).hexdigest()[:16]
    return f"{filename}:{digest}"


def _token_usage_summary(result: dict[str, Any]) -> dict[str, int]:
    usage = result.get("token_usage") or result.get("enhancement", {}).get("token_usage") or {}
    if not isinstance(usage, dict):
        return {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
    input_tokens = int(usage.get("input_tokens", 0) or 0)
    output_tokens = int(usage.get("output_tokens", 0) or 0)
    total_tokens = int(usage.get("total_tokens", input_tokens + output_tokens) or 0)
    return {
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "total_tokens": total_tokens,
    }


def _inline_diff_html(before: str, after: str) -> str:
    before_tokens = re.findall(r"\S+|\s+", before)
    after_tokens = re.findall(r"\S+|\s+", after)
    matcher = difflib.SequenceMatcher(None, before_tokens, after_tokens)
    parts: list[str] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        old_chunk = html.escape("".join(before_tokens[i1:i2]))
        new_chunk = html.escape("".join(after_tokens[j1:j2]))
        if tag == "equal":
            parts.append(old_chunk)
        elif tag == "delete":
            parts.append(
                '<span style="background-color:#fee2e2;color:#991b1b;'
                'text-decoration:line-through;padding:1px 3px;border-radius:3px;">'
                f"{old_chunk}</span>"
            )
        elif tag == "insert":
            parts.append(
                '<span style="background-color:#dcfce7;color:#166534;'
                'font-weight:600;padding:1px 3px;border-radius:3px;">'
                f"{new_chunk}</span>"
            )
        elif tag == "replace":
            parts.append(
                '<span style="background-color:#fee2e2;color:#991b1b;'
                'text-decoration:line-through;padding:1px 3px;border-radius:3px;">'
                f"{old_chunk}</span>"
                '<span style="background-color:#dcfce7;color:#166534;'
                'font-weight:600;padding:1px 3px;border-radius:3px;">'
                f"{new_chunk}</span>"
            )
    body = "".join(parts).replace("\n", "<br>")
    return (
        '<div style="padding:10px 12px;border:1px solid rgba(128,128,128,0.25);'
        'border-radius:6px;font-size:0.92rem;line-height:1.6;margin-bottom:8px;">'
        f"{body}</div>"
    )


def _markdown_report(result: dict[str, Any]) -> str:
    document = result.get("document", {})
    analysis = result.get("analysis", {})
    baseline = result.get("baseline", {})
    enhancement = result.get("enhancement", {})
    usage = _token_usage_summary(result)
    lines = [
        f"# Optimized case study: {document.get('filename', 'Case study')}",
        "",
        f"- **SEO score:** {baseline.get('quality_score', enhancement.get('score', 0))}/100",
        f"- **Recommendation mode:** {result.get('recommendation_mode', 'Rule-Based Fallback')}",
        f"- **Search intent:** {analysis.get('intent') or 'Not classified'}",
        f"- **Word count:** {document.get('word_count', 0)}",
        f"- **Token usage:** {usage['total_tokens']} total ({usage['input_tokens']} in / {usage['output_tokens']} out)",
        "",
        "## Keywords",
    ]
    for group in ("primary_keywords", "secondary_keywords", "long_tail_keywords"):
        values = analysis.get(group, [])
        lines.append(f"- **{group.replace('_', ' ').title()}:** {', '.join(values) or 'None'}")

    readability = analysis.get("readability_review", {})
    lines.extend(["", "## LLM readability review"])
    lines.append(
        "Qualitative review of the supplied excerpts; deterministic readability checks "
        "remain the score source."
    )
    lines.append(readability.get("summary") or "LLM readability review unavailable.")
    for label, key in (("Strengths", "strengths"), ("Suggested improvements", "improvements")):
        values = readability.get(key, [])
        if values:
            lines.extend(["", f"### {label}", *[f"- {value}" for value in values]])

    research = result.get("research", {})
    geo = analysis.get("ai_overview_keywords", {})
    lines.extend(["", "## Google AI Overview (GEO) Keywords & Answer Snippets"])
    title_terms = geo.get("title_core_terms") or research.get("title_terms", {}).get(
        "title_core_terms", []
    )
    lines.append(f"- **Title core terms:** {', '.join(title_terms) or 'None'}")
    lines.extend(["", "### Title-derived trigger queries"])
    lines.extend(
        f"- {query}" for query in research.get("title_trigger_queries", [])
    )
    lines.extend(["", "### Google Autocomplete suggestions"])
    lines.extend(
        f"- {suggestion}" for suggestion in research.get("suggestions", [])
    )
    lines.extend(["", "### AI Overview queries and direct answers"])
    queries = geo.get("ai_overview_queries", [])
    snippets = geo.get("direct_answer_snippets", [])
    alignment_results = geo.get("alignment_results", [])
    if queries or snippets:
        for index, query in enumerate(queries):
            snippet = snippets[index] if index < len(snippets) else ""
            alignment = (
                alignment_results[index]
                if index < len(alignment_results)
                else {}
            )
            lines.extend([f"**Query:** {query}"])
            if alignment.get("verified") and snippet:
                lines.extend(
                    [
                        "**Source match:** Verified; the LLM judged the query relevant "
                        "and the answer supported, and the quoted evidence was found.",
                        f"- **Source evidence:** {alignment.get('source_evidence', '')}",
                        "**Direct answer snippet:**",
                        "```text",
                        snippet,
                        "```",
                    ]
                )
            else:
                reason = "; ".join(alignment.get("issues", [])) or (
                    "No verified source-alignment result is available."
                )
                lines.append(f"**Answer withheld:** {reason}")
    else:
        lines.append(
            "Grounded answer snippets were not generated; review the title-derived "
            "queries above and provide additional source evidence before publishing."
        )

    lines.extend(["", "## On-page checklist"])
    for item in baseline.get("checks", []):
        lines.extend(
            [
                f"### {item['status'].upper()}: {item['item']}",
                f"- **Where:** {item['location']}",
                f"- **What:** {item['current']}",
                f"- **How:** {item['action']}",
                "```text",
                item["replacement"],
                "```",
            ]
        )

    lines.extend(["", "## Recommended SEO elements"])
    lines.extend(
        [
            f"- **Meta title ({len(enhancement.get('meta_title', ''))} chars):** "
            f"{enhancement.get('meta_title', '')}",
            f"- **Meta description ({len(enhancement.get('meta_description', ''))} chars):** "
            f"{enhancement.get('meta_description', '')}",
            f"- **URL slug:** {enhancement.get('slug', '')}",
            f"- **H1:** {enhancement.get('h1_suggestion', '')}",
            f"- **CTA:** {enhancement.get('cta', '')}",
            "",
            "### H1-H3 outline",
            *[f"- {line}" for line in enhancement.get("outline", [])],
            "",
            "### FAQs",
        ]
    )
    for faq in enhancement.get("faqs", []):
        lines.append(f"- **{faq.get('question', '')}** {faq.get('answer', '')}")
    for key, label in (
        ("image_alt_text", "Image alt text"),
        ("internal_links", "Internal link suggestions"),
        ("external_links", "External link suggestions"),
    ):
        lines.extend(["", f"### {label}"])
        lines.extend(f"- {value}" for value in enhancement.get(key, []))

    json_ld_block = generate_json_ld(document, enhancement)
    lines.extend(
        [
            "",
            "### JSON-LD Structured Data",
            "```html",
            json_ld_block,
            "```",
        ]
    )

    lines.extend(["", "## Before -> After"])
    for rewrite in enhancement.get("rewritten_sections", []):
        lines.extend(
            [
                f"### {rewrite.get('location') or rewrite.get('section', 'Content')}",
                f"**Why:** {rewrite.get('why') or 'Improves clarity and relevance.'}",
                "**Before**",
                "```text",
                rewrite.get("before") or "(No original excerpt supplied.)",
                "```",
                "**After**",
                "```text",
                rewrite.get("text", ""),
                "```",
            ]
        )
    for rewrite in baseline.get("sentence_rewrites", []):
        lines.extend(
            [
                f"### {rewrite['location']} (readability)",
                "**Before**",
                "```text",
                rewrite["before"],
                "```",
                "**After**",
                "```text",
                rewrite["after"],
                "```",
            ]
        )
    lines.extend(["", "## Warnings"])
    lines.extend(f"- {warning}" for warning in result.get("warnings", []))
    if result.get("llm_error"):
        lines.extend(["", "## Exact LLM error", "```text", result["llm_error"], "```"])
    return "\n".join(lines)


def _render_keyword_summary(analysis: dict[str, Any]) -> None:
    st.subheader("Keyword and intent summary")
    columns = st.columns(4)
    groups = (
        ("Primary", "primary_keywords"),
        ("Secondary", "secondary_keywords"),
        ("Long-tail", "long_tail_keywords"),
    )
    for column, (label, key) in zip(columns[:3], groups):
        values = analysis.get(key, [])
        with column:
            st.markdown(f"**{label}**")
            st.write(", ".join(values) if values else "No keyword signals available")
    with columns[3]:
        st.markdown("**Search intent**")
        st.write(analysis.get("intent") or "Not classified")


def _render_competitor_outlines(research: dict[str, Any]) -> None:
    competitors = research.get("competitors", [])
    st.subheader("Competitor heading benchmarks")
    if not competitors:
        st.info("No live competitor headings were fetched for this run.")
        return
    for index, comp in enumerate(competitors, start=1):
        url = comp.get("url", f"Competitor #{index}")
        headings = comp.get("headings", [])
        with st.expander(f"Competitor #{index}: {url} ({len(headings)} headings)"):
            if headings:
                outline_text = "\n".join(
                    f"{item.get('level', 'h2').upper()}: {item.get('text', '')}"
                    for item in headings
                )
                st.code(outline_text, language="text")
            else:
                st.caption("No H1-H3 headings extracted.")


def _render_readability_review(analysis: dict[str, Any]) -> None:
    review = analysis.get("readability_review", {})
    st.subheader("LLM readability review")
    st.caption(
        "Qualitative review of the supplied excerpts. The deterministic readability "
        "checks remain the source of the score."
    )
    if not review.get("summary") and not review.get("strengths") and not review.get("improvements"):
        st.info("LLM readability review is unavailable for this run.")
        return
    if review.get("summary"):
        st.write(review["summary"])
    strengths = review.get("strengths", [])
    improvements = review.get("improvements", [])
    left, right = st.columns(2)
    with left:
        st.markdown("**What reads well**")
        if strengths:
            for item in strengths:
                st.write(f"- {item}")
        else:
            st.caption("No strengths were returned.")
    with right:
        st.markdown("**Suggested improvements**")
        if improvements:
            for item in improvements:
                st.write(f"- {item}")
        else:
            st.caption("No improvements were returned.")


def _render_geo_section(result: dict[str, Any]) -> None:
    st.subheader("Google AI Overview (GEO) Keywords & Answer Snippets")
    st.caption(
        "The LLM checks these suggested questions and answers against the uploaded "
        "case study; this does not fetch or predict Google's live AI Overview."
    )
    research = result.get("research", {})
    geo = result.get("analysis", {}).get("ai_overview_keywords", {})
    title_terms = geo.get("title_core_terms") or research.get("title_terms", {}).get(
        "title_core_terms", []
    )
    st.markdown("**Title core terms**")
    st.write(", ".join(title_terms) if title_terms else "No title terms were extracted.")

    queries_column, suggestions_column = st.columns(2)
    with queries_column:
        st.markdown("**Title-derived trigger queries**")
        trigger_queries = research.get("title_trigger_queries", [])
        if trigger_queries:
            st.code("\n".join(trigger_queries), language="text")
        else:
            st.write("No title-derived queries available.")
    with suggestions_column:
        st.markdown("**Google Autocomplete suggestions**")
        suggestions = research.get("suggestions", [])
        if suggestions:
            st.code("\n".join(suggestions), language="text")
        else:
            st.write("Autocomplete suggestions unavailable.")

    st.markdown("**Copy-ready AI Overview direct answers**")
    ai_queries = geo.get("ai_overview_queries", [])
    snippets = geo.get("direct_answer_snippets", [])
    alignment_results = geo.get("alignment_results", [])
    if not ai_queries and not snippets:
        st.info(
            "Grounded answer snippets were not generated. Add source evidence or "
            "retry analysis before publishing answers."
        )
        return
    for index, query in enumerate(ai_queries):
        snippet = snippets[index] if index < len(snippets) else ""
        alignment = (
            alignment_results[index]
            if index < len(alignment_results)
            else {}
        )
        with st.container(border=True):
            st.markdown(f"**{query}**")
            if alignment.get("verified") and snippet:
                st.success(
                    "Source check passed: query relevance, answer support, exact "
                    "source evidence, and 40-60 word length."
                )
                st.caption(f"Source evidence: {alignment.get('source_evidence', '')}")
                st.code(snippet, language="text")
            else:
                issues = alignment.get("issues", [])
                st.warning(
                    "Answer withheld: "
                    + (" ".join(issues) if issues else "No verified source-alignment result.")
                )


def _render_checklist(checks: list[dict[str, Any]]) -> None:
    _render_anchor("seo-checklist")
    st.subheader("Actionable checklist · What → Where → How")
    remaining = list(checks)
    for category in SEO_CATEGORIES:
        category_checks = [
            item for item in remaining if item.get("category") == category
        ]
        _render_anchor(f"seo-{category.lower()}")
        st.markdown(f"### {category}")
        if not category_checks:
            st.caption("No checklist items in this category.")
            continue
        for item in category_checks:
            remaining.remove(item)
            badge = {"pass": "✅ PASS", "warn": "⚠️ WARN", "fail": "❌ FAIL"}.get(
                item.get("status", ""), "ℹ️ REVIEW"
            )
            with st.container(border=True):
                st.markdown(f"**{badge} · {item['item']}**")
                st.caption(f"Where: {item['location']} · Category: {item['category']}")
                st.markdown("**What was found:**")
                st.code(item["current"], language="text")
                st.markdown(f"**How to improve:** {item['action']}")
                st.code(item["replacement"], language="text")
    for item in remaining:
        badge = {"pass": "✅ PASS", "warn": "⚠️ WARN", "fail": "❌ FAIL"}.get(
            item.get("status", ""), "ℹ️ REVIEW"
        )
        with st.container(border=True):
            st.markdown(f"**{badge} · {item['item']}**")
            st.caption(f"Where: {item['location']} · Category: {item['category']}")
            st.markdown("**What was found:**")
            st.code(item["current"], language="text")
            st.markdown(f"**How to improve:** {item['action']}")
            st.code(item["replacement"], language="text")


def _render_seo_elements(document: dict[str, Any], enhancement: dict[str, Any]) -> None:
    st.subheader("Ready-to-use SEO elements")
    left, right = st.columns(2)
    with left:
        title = enhancement.get("meta_title", "")
        st.markdown(f"**Meta title · {len(title)} characters**")
        st.code(title or "No title suggestion could be generated.", language="text")
        description = enhancement.get("meta_description", "")
        st.markdown(f"**Meta description · {len(description)} characters**")
        st.code(description or "No description suggestion could be generated.", language="text")
        st.markdown("**URL slug**")
        st.code(enhancement.get("slug") or "case-study", language="text")
        st.markdown("**H1 suggestion**")
        st.code(enhancement.get("h1_suggestion") or "Add one descriptive H1.", language="text")
        st.markdown("**CTA**")
        st.code(
            enhancement.get("cta")
            or "Discuss how this approach could support your team's goals.",
            language="text",
        )
    with right:
        st.markdown("**H1-H3 outline**")
        outline = enhancement.get("outline", [])
        st.code(
            "\n".join(outline)
            if outline
            else "H1: Case study\nH2: Challenge\nH2: Approach\nH2: Results",
            language="text",
        )
        st.markdown("**FAQs**")
        faqs = enhancement.get("faqs", [])
        if faqs:
            for faq in faqs:
                with st.expander(faq.get("question", "Question")):
                    st.write(faq.get("answer", ""))
        else:
            st.info("No FAQ suggestions returned.")
    for key, label in (
        ("image_alt_text", "Image alt texts"),
        ("internal_links", "Internal link suggestions"),
        ("external_links", "External link suggestions"),
    ):
        values = enhancement.get(key, [])
        st.markdown(f"**{label}**")
        st.code(
            "\n".join(values) if values else "No verified suggestions from the available source.",
            language="text",
        )

    st.markdown("**JSON-LD Structured Data (Article + FAQPage)**")
    st.caption("Copy and paste into your page `<head>` for rich snippet eligibility.")
    st.code(generate_json_ld(document, enhancement), language="html")


def _render_rewrites(result: dict[str, Any]) -> None:
    st.subheader("Content changes · Before → After")
    baseline = result.get("baseline", {})
    enhancement = result.get("enhancement", {})
    rewrites = enhancement.get("rewritten_sections", [])
    for rewrite in rewrites:
        before_text = str(rewrite.get("before", ""))
        after_text = str(rewrite.get("text", ""))
        with st.container(border=True):
            st.markdown(
                f"**{rewrite.get('location') or rewrite.get('section', 'Content')}**"
            )
            st.caption(f"Why: {rewrite.get('why') or 'Improves clarity and relevance.'}")
            if before_text and after_text:
                st.markdown("**Word-level diff**")
                st.markdown(_inline_diff_html(before_text, after_text), unsafe_allow_html=True)
            before, after = st.columns(2)
            with before:
                st.markdown("**Before**")
                st.code(before_text or "(No original excerpt supplied.)", language="text")
            with after:
                st.markdown("**After**")
                st.code(after_text, language="text")
    for rewrite in baseline.get("sentence_rewrites", []):
        with st.container(border=True):
            st.markdown(f"**{rewrite['location']} · readability**")
            before, after = st.columns(2)
            with before:
                st.markdown("**Before**")
                st.code(rewrite["before"], language="text")
            with after:
                st.markdown("**After**")
                st.code(rewrite["after"], language="text")
            st.caption("Word order and numeric fact strings are preserved; only clause breaks are added.")
    if not rewrites and not baseline.get("sentence_rewrites"):
        st.info("No safe text rewrite was needed or produced. Use the checklist for precise copy changes.")


def _render_full_case_study(
    result: dict[str, Any],
    document: dict[str, Any],
    analysis: dict[str, Any],
    enhancement: dict[str, Any],
    baseline: dict[str, Any],
    fallback_score: int,
) -> None:
    optimized = result.get("optimized_case_study") or build_optimized_case_study(
        document, analysis, enhancement, baseline
    )
    st.subheader("Publish-Ready Optimized Case Study")
    m1, m2, m3, m4 = st.columns(4)
    m1.metric("Original Score", f"{optimized.get('before_score', fallback_score)}/100")
    m2.metric(
        "Optimized Score",
        f"{optimized.get('after_score', fallback_score)}/100",
        delta=f"{optimized.get('score_delta', 0):+d} pts",
    )
    m3.metric("Patched Sections", len(optimized.get("applied_rewrites", [])))
    m4.metric("Optimized Word Count", optimized.get("word_count", 0))

    unmatched = optimized.get("unmatched_rewrites", [])
    if unmatched:
        st.info(
            f"{len(unmatched)} rewrite suggestion(s) could not be auto-matched verbatim "
            "and remain available in Tab 4 for manual paste."
        )

    base_name = re.sub(
        r"[^A-Za-z0-9._-]+",
        "-",
        document.get("filename", "case-study").rsplit(".", 1)[0],
    )
    dl_col1, dl_col2 = st.columns(2)
    with dl_col1:
        st.download_button(
            "Download Publish-Ready Case Study (.md)",
            data=optimized.get("publish_markdown", ""),
            file_name=f"{base_name}-publish-ready.md",
            mime="text/markdown",
            type="primary",
            key="dl_publish_md",
        )
    with dl_col2:
        docx_bytes = build_optimized_docx_bytes(optimized, enhancement)
        st.download_button(
            "Download Publish-Ready Case Study (.docx)",
            data=docx_bytes,
            file_name=f"{base_name}-publish-ready.docx",
            mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            key="dl_publish_docx",
        )

    view_mode = st.radio(
        "Preview format",
        ["Rendered Preview", "Raw Publish-Ready Markdown"],
        horizontal=True,
        key="full_doc_preview_mode",
    )
    if view_mode == "Rendered Preview":
        with st.container(border=True):
            st.markdown(optimized.get("clean_body_markdown", ""))
    else:
        st.code(optimized.get("publish_markdown", ""), language="markdown")


def _render_static_page_generator(result: dict[str, Any]) -> None:
    st.subheader("Static Case Study Page Generator")
    st.caption(
        "Creates a developer handoff from the bundled MagnusMinds template. "
        "Source fields without verified evidence remain blank; verify paths and code before publishing."
    )
    if not result.get("case_study_page_requested"):
        st.info("Click **Generate Case Study Page** above to prepare the downloadable implementation brief.")
        return

    markdown = str(result.get("case_study_page_markdown", "")).strip()
    if not markdown:
        st.error("The static page brief was not generated. Re-run generation and review any template error.")
        return

    slug = str(result.get("enhancement", {}).get("slug") or "case-study").strip()
    filename = re.sub(r"[^A-Za-z0-9._-]+", "-", slug).strip("-") or "case-study"
    st.download_button(
        "Download Case Study Page Brief (.md)",
        data=markdown,
        file_name=f"{filename}-static-page.md",
        mime="text/markdown",
        type="primary",
        key="dl_case_study_static_page",
    )
    with st.expander("Preview generated Markdown"):
        st.code(markdown, language="markdown")


def _render_video_promo(
    document: dict[str, Any],
    analysis: dict[str, Any],
    enhancement: dict[str, Any],
    cache_key: str,
) -> None:
    st.subheader("Case Study Promo Video Generator")
    st.caption(
        "Renders a 24 FPS animated motion-graphic MP4 with neural voiceover locally for free, "
        "or generates a cinematic clip via Google Veo."
    )
    brief = build_case_study_video_brief(document, analysis, enhancement)

    opt_col1, opt_col2 = st.columns(2)
    with opt_col1:
        aspect_ratio = str(
            st.radio(
                "Aspect ratio",
                ["16:9", "9:16"],
                horizontal=True,
                help="Use 16:9 for LinkedIn/YouTube or 9:16 for Reels/Shorts.",
                key=f"video_aspect_{cache_key}",
            )
            or "16:9"
        )
    with opt_col2:
        voice_choice = str(
            st.selectbox(
                "Voiceover narrator (100% Free Neural TTS)",
                [
                    "en-US-AndrewNeural",
                    "en-US-AvaNeural",
                    "en-US-BrianNeural",
                    "en-GB-SoniaNeural",
                    "None",
                ],
                key=f"video_voice_{cache_key}",
            )
            or "en-US-AndrewNeural"
        )

    with st.expander("Preview 4-scene storyboard & narration script"):
        for idx, scene in enumerate(brief.get("scenes", []), start=1):
            st.markdown(f"**Scene {idx} · {scene['badge']}:** {scene['title']}")
            st.caption(f"Narration: {scene['narration']}")

    edited_prompt = st.text_area(
        "AI Video Prompt (for Google Veo)",
        value=brief["veo_prompt"],
        height=95,
        key=f"video_prompt_{cache_key}",
    )

    video_state_key = f"video_bytes:{cache_key}"
    label_state_key = f"video_label:{cache_key}"

    vcol1, vcol2 = st.columns(2)
    with vcol1:
        if st.button("Create Animated Promo Video (.mp4)", type="primary", key="btn_free_video"):
            with st.spinner("Synthesizing voiceover & rendering 24 FPS motion graphics..."):
                try:
                    mp4_bytes, note = render_free_summary_video(
                        brief, aspect_ratio=aspect_ratio, voice=voice_choice
                    )
                    st.session_state[video_state_key] = mp4_bytes
                    st.session_state[label_state_key] = f"Animated Promo Video ({note})"
                except Exception as exc:
                    st.error(f"Local video rendering failed: {exc}")
    with vcol2:
        if st.button("Generate AI Video with Google Veo (.mp4)", key="btn_veo_video"):
            with st.spinner("Generating AI video with Google Veo (typically 30-90s)..."):
                try:
                    prompt_text = (edited_prompt or brief["veo_prompt"]).strip()
                    st.session_state[video_state_key] = generate_veo_video(
                        prompt_text, aspect_ratio=aspect_ratio
                    )
                    st.session_state[label_state_key] = "Google Veo AI Video"
                except Exception as exc:
                    st.error(
                        f"Veo API call failed: {exc}. "
                        "Use the Animated Promo Video button on the left for free narrated MP4s."
                    )

    video_bytes = st.session_state.get(video_state_key)
    if video_bytes:
        st.markdown(f"**Preview: {st.session_state.get(label_state_key, 'Promo Video')}**")
        st.video(video_bytes)
        video_name = re.sub(
            r"[^A-Za-z0-9._-]+",
            "-",
            document.get("filename", "case-study").rsplit(".", 1)[0],
        )
        st.download_button(
            "Download Promo Video (.mp4)",
            data=video_bytes,
            file_name=f"{video_name}-promo.mp4",
            mime="video/mp4",
            key="dl_promo_video",
        )


def _render_result(result: dict[str, Any], cache_key: str) -> None:
    if result.get("errors") and not result.get("document"):
        for error in result["errors"]:
            st.error(error)
        return

    document = result.get("document", {})
    baseline = result.get("baseline", {})
    enhancement = result.get("enhancement", {})
    analysis = result.get("analysis", {})
    mode = result.get("recommendation_mode", "Rule-Based Fallback")
    error = result.get("llm_error", "")
    if mode == "Rule-Based Fallback":
        with st.container(border=True):
            st.warning(
                "Mode: Rule-Based Fallback. Deterministic recommendations are shown; "
                "LLM rewrites are omitted unless fact preservation can be verified."
            )
            st.markdown("**Exact LLM error reason**")
            if error:
                st.code(error, language="text")
            else:
                st.code("No provider response was available.", language="text")
    else:
        st.success(f"Mode: {mode}")

    score = baseline.get(
        "quality_score",
        enhancement.get("score", round(baseline.get("score", 0) * 100 / 60)),
    )
    usage = _token_usage_summary(result)
    st.subheader("SEO score and category breakdown")
    columns = st.columns(6)
    columns[0].markdown("[**Overall ↓**](#seo-checklist)")
    columns[0].markdown(f"## {score}/100")
    for column, category in zip(columns[1:], SEO_CATEGORIES):
        detail = baseline.get("categories", {}).get(category, {})
        column.markdown(f"[**{category} ↓**](#seo-{category.lower()})")
        column.markdown(f"## {detail.get('score', 0)}/100")
        column.caption(f"{detail.get('passed', 0)}/{detail.get('total', 0)} checks")
    st.progress(max(0, min(100, int(score))))
    st.caption(
        f"Deterministic quality score: {score}/100 · "
        f"Words: {document.get('word_count', 0)} · "
        f"LLM calls: {result.get('llm_calls', 0)}/2 · "
        f"Tokens: {usage['total_tokens']} ({usage['input_tokens']} in / {usage['output_tokens']} out)"
    )

    (
        tab_checklist,
        tab_keywords,
        tab_assets,
        tab_rewrites,
        tab_full_doc,
        tab_video,
        tab_static_page,
    ) = st.tabs(
        [
            "1. Checklist & Score",
            "2. Keywords, GEO & Competitors",
            "3. SEO Assets & JSON-LD",
            "4. Before → After Rewrites",
            "5. Full Optimized Case Study",
            "6. Video Promo",
            "7. Static Page Generator",
        ]
    )

    with tab_checklist:
        _render_checklist(baseline.get("checks", []))
        if enhancement.get("gap_analysis"):
            st.subheader("Additional opportunities")
            for item in enhancement["gap_analysis"]:
                st.write(f"- {item}")

    with tab_keywords:
        _render_keyword_summary(analysis)
        _render_geo_section(result)
        _render_competitor_outlines(result.get("research", {}))

    with tab_assets:
        _render_seo_elements(document, enhancement)

    with tab_rewrites:
        _render_rewrites(result)
        _render_readability_review(analysis)

    with tab_full_doc:
        _render_full_case_study(
            result, document, analysis, enhancement, baseline, score
        )

    with tab_video:
        _render_video_promo(document, analysis, enhancement, cache_key)

    with tab_static_page:
        _render_static_page_generator(result)

    if result.get("warnings"):
        with st.expander("Network and provider warnings"):
            for warning in result["warnings"]:
                st.warning(warning)

    report = _markdown_report(result)
    filename = re.sub(
        r"[^A-Za-z0-9._-]+",
        "-",
        document.get("filename", "case-study").rsplit(".", 1)[0],
    )
    st.download_button(
        "Download Full SEO Audit Report (.md)",
        data=report,
        file_name=f"{filename}-seo-audit.md",
        mime="text/markdown",
        key="dl_audit_md",
    )


def main() -> None:
    st.set_page_config(
        page_title="Case Study SEO Review",
        page_icon="🔎",
        layout="wide",
    )
    st.title("Case Study SEO Review Workspace")
    st.caption(
        "Deterministic on-page analysis, compact LLM recommendations, full "
        "optimized export, and promo video generation. At most two LLM calls per run."
    )
    uploaded = st.file_uploader(
        "Upload a case study",
        type=[extension.lstrip(".") for extension in sorted(SUPPORTED_EXTENSIONS)],
    )
    if uploaded:
        file_bytes = uploaded.getvalue()
        cache_key = _file_cache_key(uploaded.name, file_bytes)
        analyze_col, generate_col = st.columns(2)
        analyze_clicked = analyze_col.button(
            "Analyze case study", key="analyze_btn"
        )
        generate_clicked = generate_col.button(
            "Generate Case Study Page",
            type="primary",
            key="generate_case_study_page_btn",
        )
        if analyze_clicked or generate_clicked:
            action = "Generating the static page brief" if generate_clicked else "Analyzing the case study"
            with st.spinner(f"{action}; running the existing workflow (maximum two LLM calls)..."):
                st.session_state["seo_result"] = seo_workflow.invoke(
                    {"filename": uploaded.name, "file_bytes": file_bytes}
                )
                st.session_state["seo_result"]["case_study_page_requested"] = generate_clicked
                st.session_state["seo_cache_key"] = cache_key

        if st.session_state.get("seo_cache_key") == cache_key and "seo_result" in st.session_state:
            _render_result(st.session_state["seo_result"], cache_key)


if __name__ == "__main__":
    main()
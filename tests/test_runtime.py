import os
import re
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import httpx
from docx import Document
from dotenv import dotenv_values
from streamlit.testing.v1 import AppTest

from app.graph.workflow import seo_workflow
from app.schemas import Analysis, Enhancement, Rewrite
from app.services.docx_export import build_optimized_docx
from app.services.scorer import check_seo, fallback_seo_elements
from app.services.seo_free import (
    extract_title_terms,
    google_suggestions,
    research,
    title_trigger_queries,
)


ROOT = Path(__file__).resolve().parents[1]
SAMPLE_TEXT = (
    "# Case Study: Acme\n\nAcme achieved 15% growth.\n\n"
    + " ".join(["details"] * 500)
)
RESEARCH = {
    "suggestions": [],
    "title": "Case Study: Acme",
    "title_terms": {
        "core_topic": "acme",
        "technology_service": "acme",
        "outcome": "",
        "title_core_terms": ["acme"],
    },
    "title_trigger_queries": ["how to acme", "what is acme"],
    "competitors": [
        {
            "url": "https://example.test",
            "headings": [{"level": "h1", "text": "Competitor"}],
        }
    ],
    "warnings": [],
}
ANALYSIS = Analysis(
    locked_facts=["Acme", "15%"],
    intent="informational",
    primary_keywords=["case study"],
    ai_overview_keywords={
        "title_core_terms": ["Acme", "growth"],
        "ai_overview_queries": ["How did Acme achieve growth?"],
        "direct_answer_snippets": [
            "The case study reports that Acme achieved 15% growth. It describes the "
            "challenge, approach, and documented outcome for readers evaluating a "
            "similar initiative. The source does not establish that the same result "
            "will apply elsewhere, so teams should review the original context and "
            "validate its methods against their own requirements."
        ],
    },
)


class RuntimeTests(unittest.TestCase):
    def test_gemini_environment_and_client_configuration(self):
        config = dotenv_values(ROOT / ".env")
        self.assertEqual(config.get("LLM_PROVIDER"), "gemini")
        self.assertEqual(config.get("GEMINI_MODEL"), "gemini-2.5-flash")
        self.assertTrue(config.get("GEMINI_API_KEY") or config.get("GOOGLE_API_KEY"))

        with patch.dict(
            os.environ,
            {
                "LLM_PROVIDER": "gemini",
                "GOOGLE_API_KEY": "offline-test-key-not-real",
            },
        ):
            from app.graph.nodes import _get_llm

            model = _get_llm()
            model.with_structured_output(Analysis, method="json_schema")
            model.with_structured_output(Enhancement, method="json_schema")
        with patch.dict(
            os.environ,
            {
                "LLM_PROVIDER": "gemini",
                "GEMINI_API_KEY": "",
                "GOOGLE_API_KEY": "",
            },
        ):
            with self.assertRaisesRegex(ValueError, "Set GEMINI_API_KEY"):
                _get_llm()

    def test_streamlit_cloud_secrets_configure_gemini(self):
        from app.graph import nodes

        cloud_secrets = {
            "LLM_PROVIDER": "gemini",
            "GEMINI_API_KEY": "offline-cloud-secret",
            "GEMINI_MODEL": "gemini-2.5-flash",
        }
        with (
            patch.object(
                nodes,
                "_streamlit_secret",
                side_effect=lambda name: cloud_secrets.get(name, ""),
            ),
            patch.dict(
                os.environ,
                {
                    "LLM_PROVIDER": "",
                    "GEMINI_API_KEY": "",
                    "GOOGLE_API_KEY": "",
                    "GEMINI_MODEL": "",
                },
            ),
            patch("langchain_google_genai.ChatGoogleGenerativeAI") as client,
        ):
            nodes._get_llm()

        self.assertEqual(client.call_args.kwargs["api_key"], "offline-cloud-secret")
        self.assertEqual(client.call_args.kwargs["model"], "gemini-2.5-flash")
        self.assertFalse(client.call_args.kwargs["vertexai"])

    def test_pipeline_caps_calls_and_preserves_locked_facts(self):
        enhancement = Enhancement(
            score=86,
            rewritten_sections=[
                Rewrite(section="intro", text="Acme achieved 15% growth.")
            ],
        )
        with (
            patch("app.graph.nodes.research", return_value=RESEARCH),
            patch(
                "app.graph.nodes._invoke_schema",
                side_effect=[ANALYSIS, enhancement],
            ) as invoke,
        ):
            result = seo_workflow.invoke(
                {
                    "filename": "sample.md",
                    "file_bytes": SAMPLE_TEXT.encode("utf-8"),
                }
            )

        self.assertEqual(invoke.call_count, 2)
        self.assertEqual(result["llm_calls"], 2)
        self.assertEqual(result["file_bytes"], SAMPLE_TEXT.encode("utf-8"))
        self.assertEqual(
            result["enhancement"]["score"], result["baseline"]["quality_score"]
        )
        self.assertTrue(result["enhancement"]["rewritten_sections"])
        self.assertIn("ai_overview_keywords", result["analysis"])
        for call in invoke.call_args_list:
            payload = call.args[2]
            self.assertLessEqual(len(payload["headings"]), 15)
            self.assertLessEqual(len(payload["intro"].split()), 250)
            self.assertLessEqual(len(payload["tail"].split()), 200)
            self.assertLessEqual(len(payload["competitors"]), 3)
        title_signals = invoke.call_args_list[0].args[2]["title_signals"]
        self.assertLessEqual(len(title_signals["trigger_queries"]), 8)
        self.assertIn("acme", title_signals["core_terms"])

    def test_pipeline_withholds_rewrite_that_drops_a_locked_fact(self):
        enhancement = Enhancement(
            score=86,
            rewritten_sections=[Rewrite(section="intro", text="Revenue grew.")],
        )
        with (
            patch("app.graph.nodes.research", return_value=RESEARCH),
            patch(
                "app.graph.nodes._invoke_schema",
                side_effect=[ANALYSIS, enhancement],
            ),
        ):
            result = seo_workflow.invoke(
                {
                    "filename": "sample.md",
                    "file_bytes": SAMPLE_TEXT.encode("utf-8"),
                }
            )

        self.assertEqual(result["llm_calls"], 2)
        self.assertEqual(result["enhancement"]["rewritten_sections"], [])
        self.assertTrue(
            any(
                "withheld" in item.lower()
                for item in result["enhancement"]["gap_analysis"]
            )
        )

    def test_quota_failure_skips_enhancement_and_rewrite(self):
        quota_error = RuntimeError(
            "Error calling model (RESOURCE_EXHAUSTED): 429 quota exceeded"
        )
        with (
            patch("app.graph.nodes.research", return_value=RESEARCH),
            patch("app.graph.nodes._invoke_schema", side_effect=quota_error) as invoke,
        ):
            result = seo_workflow.invoke(
                {
                    "filename": "sample.md",
                    "file_bytes": SAMPLE_TEXT.encode("utf-8"),
                }
            )

        self.assertEqual(invoke.call_count, 1)
        self.assertEqual(result["llm_calls"], 1)
        self.assertFalse(result["analysis_available"])
        self.assertEqual(result["enhancement"]["rewritten_sections"], [])
        self.assertTrue(
            any("resource_exhausted" in item.lower() for item in result["warnings"])
        )

    def test_missing_api_key_uses_rule_based_suggestions(self):
        with (
            patch.dict(
                os.environ,
                {
                    "LLM_PROVIDER": "gemini",
                    "GEMINI_API_KEY": "",
                    "GOOGLE_API_KEY": "",
                },
            ),
            patch("app.graph.nodes.research", return_value=RESEARCH),
        ):
            result = seo_workflow.invoke(
                {
                    "filename": "sample.md",
                    "file_bytes": SAMPLE_TEXT.encode("utf-8"),
                }
            )

        self.assertEqual(result["recommendation_mode"], "Rule-Based Fallback")
        self.assertIn("Set GEMINI_API_KEY", result["llm_error"])
        self.assertTrue(result["enhancement"]["meta_title"])
        self.assertTrue(result["enhancement"]["meta_description"])
        self.assertTrue(result["enhancement"]["slug"])
        self.assertEqual(result["enhancement"]["rewritten_sections"], [])

    def test_competitor_403_is_reported_concisely_and_skipped(self):
        response = httpx.Response(
            403,
            request=httpx.Request("GET", "https://www.zhihu.com/question/1"),
        )
        status_error = httpx.HTTPStatusError(
            "403 Forbidden", request=response.request, response=response
        )
        with (
            patch(
                "app.services.seo_free.google_suggestions",
                return_value=([], None),
            ),
            patch("duckduckgo_search.DDGS") as ddgs,
            patch(
                "app.services.seo_free._competitor_headings",
                side_effect=status_error,
            ),
        ):
            ddgs.return_value.text.return_value = [
                {"href": "https://www.zhihu.com/question/1"}
            ]
            result = research("case study")

        self.assertEqual(result["competitors"], [])
        self.assertEqual(len(result["warnings"]), 1)
        self.assertIn("zhihu.com", result["warnings"][0])
        self.assertIn("HTTP 403", result["warnings"][0])
        self.assertIn("skipped", result["warnings"][0])
        self.assertNotIn("Forbidden", result["warnings"][0])

    def test_title_driven_autocomplete_is_capped_and_bounded(self):
        suggestions_called = []

        def fake_suggestions(query, limit):
            suggestions_called.append((query, limit))
            return ([f"{query} example"], None)

        with (
            patch(
                "app.services.seo_free.google_suggestions",
                side_effect=fake_suggestions,
            ),
            patch("duckduckgo_search.DDGS") as ddgs,
        ):
            ddgs.return_value.text.return_value = []
            result = research(
                "Acme AWS migration reduced costs by 20%",
                filename="acme_aws_cost_reduction_case_study.md",
            )

        terms = extract_title_terms(
            "Acme AWS migration reduced costs by 20%",
            "acme_aws_cost_reduction_case_study.md",
        )
        queries = title_trigger_queries(
            "Acme AWS migration reduced costs by 20%",
            "acme_aws_cost_reduction_case_study.md",
        )
        self.assertIn("aws", terms["technology_service"])
        self.assertTrue(terms["outcome"])
        self.assertLessEqual(len(queries), 8)
        self.assertEqual(len(suggestions_called), len(queries))
        self.assertLessEqual(len(suggestions_called), 8)
        self.assertTrue(all(limit == 5 for _, limit in suggestions_called))
        self.assertTrue(any(query.startswith("how to ") for query in queries))
        self.assertTrue(any(query.endswith(" architecture") for query in queries))
        self.assertTrue(any(" vs " in query for query in queries))
        self.assertEqual(result["title_trigger_queries"], queries)
        self.assertEqual(len(result["suggestions"]), len(queries))

    def test_google_autocomplete_uses_five_second_timeout(self):
        response = httpx.Response(
            200,
            json=["query", ["suggestion"]],
            request=httpx.Request("GET", "https://suggestqueries.google.com"),
        )
        with patch("app.services.seo_free.httpx.get", return_value=response) as get:
            values, error = google_suggestions("how to use a service")

        self.assertEqual(values, ["suggestion"])
        self.assertIsNone(error)
        self.assertEqual(get.call_args.kwargs["timeout"], 5.0)

    def test_rule_based_metadata_lengths_and_actionable_checklist(self):
        document = {
            "filename": "acme-case-study.md",
            "title": "",
            "meta_description": "",
            "text": "Acme grew revenue by 15%. " * 40,
            "word_count": 200,
            "headings": [{"level": "h1", "text": "Acme Growth Story"}],
            "links": [],
        }
        assets = fallback_seo_elements(document, ["B2B revenue growth"])
        baseline = check_seo(
            document,
            locked_facts=["Acme", "15%"],
            allow_text_rewrites=True,
        )
        self.assertGreaterEqual(len(assets["meta_title"]), 50)
        self.assertLessEqual(len(assets["meta_title"]), 60)
        self.assertGreaterEqual(len(assets["meta_description"]), 140)
        self.assertLessEqual(len(assets["meta_description"]), 160)
        self.assertTrue(assets["slug"])
        self.assertLessEqual(len(assets["slug"]), 80)
        self.assertTrue(assets["h1_suggestion"])
        for item in baseline["checks"]:
            self.assertTrue(item["location"])
            self.assertTrue(item["current"])
            self.assertTrue(item["action"])
            self.assertTrue(item["replacement"])
            self.assertIn(item["category"], baseline["categories"])
        self.assertIn("Readability", baseline["categories"])
        extreme = fallback_seo_elements(
            {"filename": "x.md", "title": "A" * 600, "headings": []}
        )
        self.assertGreaterEqual(len(extreme["meta_title"]), 50)
        self.assertLessEqual(len(extreme["meta_title"]), 60)
        self.assertGreaterEqual(len(extreme["meta_description"]), 140)
        self.assertLessEqual(len(extreme["meta_description"]), 160)

    def test_quality_score_changes_with_uploaded_content_and_metadata(self):
        base_document = {
            "filename": "case-study.html",
            "title": "",
            "meta_description": "",
            "text": "Simple text. " * 35,
            "word_count": len(("Simple text. " * 35).split()),
            "headings": [],
            "links": [],
        }
        short_score = check_seo(base_document)["quality_score"]
        improved_document = {
            **base_document,
            "title": "B2B Platform Implementation Case Study: Improved Results",
            "meta_description": (
                "A detailed case study describing the documented B2B platform "
                "implementation, including the challenge, approach, and results "
                "for teams considering a similar solution."
            ),
            "text": "A clear solution helps teams. " * 150,
            "word_count": len(("A clear solution helps teams. " * 150).split()),
            "headings": [
                {"level": "h1", "text": "Platform implementation"},
                {"level": "h2", "text": "Challenge"},
                {"level": "h2", "text": "Results"},
            ],
            "links": [
                "/services",
                "https://example.com/reference",
                "/case-studies",
            ],
        }
        improved_score = check_seo(improved_document)["quality_score"]

        self.assertGreater(improved_score, short_score)
        self.assertNotEqual(
            check_seo(base_document)["categories"]["Content"]["score"],
            check_seo(improved_document)["categories"]["Content"]["score"],
        )
        self.assertGreater(
            check_seo(improved_document)["categories"]["Metadata"]["score"],
            check_seo(base_document)["categories"]["Metadata"]["score"],
        )

    def test_docx_parser_counts_paragraphs_and_table_content(self):
        from app.services.parser import parse_document

        source = Document()
        source.add_paragraph("Paragraph addition has eight words in this sentence.")
        table = source.add_table(rows=1, cols=1)
        table.cell(0, 0).text = (
            "Table addition has seven useful words for the case study."
        )
        table.cell(0, 0).paragraphs[0].style = "Heading 2"
        stream = BytesIO()
        source.save(stream)

        parsed = parse_document("updated-case-study.docx", stream.getvalue())

        self.assertIn("Paragraph addition", parsed["text"])
        self.assertIn("Table addition", parsed["text"])
        self.assertEqual(
            parsed["word_count"], len(re.findall(r"\b[\w'-]+\b", parsed["text"]))
        )
        self.assertTrue(
            any(
                item["level"] == "h2" and "Table addition" in item["text"]
                for item in parsed["headings"]
            )
        )

    def test_optimized_docx_applies_only_fact_safe_exact_rewrites(self):
        source = Document()
        source.add_paragraph("Acme reported 15% growth.")
        table = source.add_table(rows=1, cols=1)
        table.cell(0, 0).text = "The team generated 12 leads."
        stream = BytesIO()
        source.save(stream)
        result = {
            "document": {"filename": "acme-case-study.docx"},
            "analysis": {"locked_facts": ["15%", "12"]},
            "baseline": {"quality_score": 75, "checks": []},
            "enhancement": {
                "meta_title": "Acme B2B growth case study",
                "rewritten_sections": [
                    {
                        "section": "Results",
                        "location": "Intro",
                        "before": "Acme reported 15% growth.",
                        "text": "Acme documented 15% growth during the initiative.",
                        "why": "Clarifies the result.",
                    },
                    {
                        "section": "Results",
                        "location": "Table 1",
                        "before": "The team generated 12 leads.",
                        "text": "The team improved lead generation.",
                        "why": "Shorter wording.",
                    },
                ],
            },
            "recommendation_mode": "Gemini LLM",
        }

        updated_bytes = build_optimized_docx(stream.getvalue(), result)
        updated = Document(BytesIO(updated_bytes))
        paragraph_texts = [paragraph.text for paragraph in updated.paragraphs]
        table_text = updated.tables[0].cell(0, 0).text
        all_text = "\n".join(paragraph_texts + [table_text])

        self.assertIn(
            "Acme documented 15% growth during the initiative.", paragraph_texts
        )
        self.assertEqual(table_text, "The team generated 12 leads.")
        self.assertIn("SEO Recommendations — Review Before Publishing", all_text)
        self.assertIn("Rewrites to apply manually", all_text)
        self.assertIn("The replacement did not preserve locked facts: 12", all_text)

    def test_optimized_docx_handles_documents_without_standard_styles(self):
        source = Document()
        source.add_paragraph("Source content remains intact.")
        for style_name in (
            "Normal",
            "Heading 1",
            "Heading 2",
            "Heading 3",
            "List Bullet",
        ):
            source.styles.element.remove(source.styles[style_name].element)
        stream = BytesIO()
        source.save(stream)

        updated_bytes = build_optimized_docx(
            stream.getvalue(),
            {
                "document": {"filename": "minimal.docx"},
                "analysis": {},
                "baseline": {"checks": []},
                "enhancement": {
                    "outline": ["H1: Suggested title", "H2: Approach"],
                    "image_alt_text": ["Diagram of the approach"],
                    "rewritten_sections": [
                        {
                            "location": "Introduction",
                            "before": "Source content remains intact.",
                            "text": "Updated source content remains intact.",
                            "why": "Clarifies the introduction.",
                        }
                    ],
                },
            },
        )
        updated = Document(BytesIO(updated_bytes))
        document_text = "\n".join(paragraph.text for paragraph in updated.paragraphs)

        self.assertIn("SEO Recommendations — Review Before Publishing", document_text)
        self.assertIn("Before: Source content remains intact.", document_text)
        self.assertIn("After: Updated source content remains intact.", document_text)
        self.assertIn("H1: Suggested title", document_text)
        self.assertIn("- Diagram of the approach", document_text)

    def test_long_sentence_suggestion_preserves_source_words_and_metrics(self):
        long_sentence = (
            "Acme used the platform to improve reporting, while the team retained "
            "the existing workflow and documented 15% growth across every key "
            "business unit in the published case study."
        )
        document = {
            "filename": "acme.md",
            "title": "Acme Case Study",
            "meta_description": "",
            "text": long_sentence + "\n\nA short paragraph.\n\nAnother short paragraph.",
            "word_count": len(long_sentence.split()) + 6,
            "headings": [{"level": "h1", "text": "Acme Case Study"}],
            "links": [],
        }
        baseline = check_seo(
            document,
            locked_facts=["Acme", "15%"],
            allow_text_rewrites=True,
        )
        rewrites = baseline["sentence_rewrites"]
        self.assertTrue(rewrites)
        rewrite = rewrites[0]
        self.assertIn("15%", rewrite["after"])
        self.assertEqual(
            re.findall(r"\b[\w'-]+\b", rewrite["before"].lower()),
            re.findall(r"\b[\w'-]+\b", rewrite["after"].lower()),
        )

    def test_enhancement_failure_returns_rule_based_assets_and_exact_error(self):
        exact_error = "429 RESOURCE_EXHAUSTED: model quota is zero"
        with (
            patch("app.graph.nodes.research", return_value=RESEARCH),
            patch(
                "app.graph.nodes._invoke_schema",
                side_effect=[ANALYSIS, RuntimeError(exact_error)],
            ) as invoke,
        ):
            result = seo_workflow.invoke(
                {
                    "filename": "sample.md",
                    "file_bytes": SAMPLE_TEXT.encode("utf-8"),
                }
            )

        self.assertEqual(invoke.call_count, 2)
        self.assertEqual(result["llm_calls"], 2)
        self.assertEqual(result["recommendation_mode"], "Rule-Based Fallback")
        self.assertEqual(result["llm_error"], exact_error)
        self.assertTrue(result["enhancement"]["meta_title"])
        self.assertTrue(result["enhancement"]["meta_description"])
        self.assertTrue(result["enhancement"]["slug"])
        self.assertTrue(result["enhancement"]["h1_suggestion"])
        self.assertTrue(result["enhancement"]["cta"])
        self.assertEqual(result["enhancement"]["rewritten_sections"], [])

    def test_streamlit_ui_starts(self):
        app = AppTest.from_file(str(ROOT / "streamlit_app.py")).run(timeout=30)
        self.assertFalse(app.exception, app.exception)
        self.assertTrue(
            any("Case Study SEO Review Workspace" in str(item.value) for item in app.title)
        )

    def test_score_categories_link_to_matching_sections(self):
        from app.ui import SEO_CATEGORIES

        result = {
            "document": {"filename": "sample.md"},
            "analysis": {},
            "baseline": {
                "score": 0,
                "checks": [],
                "categories": {
                    category: {"score": 0, "passed": 0, "total": 1}
                    for category in SEO_CATEGORIES
                },
            },
            "enhancement": {"score": 0},
            "warnings": [],
            "llm_calls": 0,
        }
        with patch("app.ui.seo_workflow.invoke", return_value=result):
            app = AppTest.from_file(str(ROOT / "streamlit_app.py")).run(timeout=30)
            app.file_uploader[0].upload(
                "sample.md", b"# Sample case study\n\nExample content.", "text/markdown"
            ).run(timeout=30)
            app.button[0].click().run(timeout=30)

        self.assertFalse(app.exception, app.exception)
        rendered = "\n".join(str(element.value) for element in app.markdown)
        self.assertIn("[**Overall ↓**](#seo-checklist)", rendered)
        for category in SEO_CATEGORIES:
            anchor = f"seo-{category.lower()}"
            self.assertIn(f"[**{category} ↓**](#{anchor})", rendered)
            self.assertIn(f'<div id="{anchor}"></div>', rendered)

    def test_geo_queries_and_answer_snippets_are_exported(self):
        from app.ui import _markdown_report

        report = _markdown_report(
            {
                "document": {"filename": "acme.md"},
                "analysis": ANALYSIS.model_dump(),
                "research": RESEARCH,
                "enhancement": {},
                "baseline": {},
            }
        )

        self.assertIn("Google AI Overview (GEO) Keywords & Answer Snippets", report)
        self.assertIn("How did Acme achieve growth?", report)
        self.assertIn("15% growth", report)


if __name__ == "__main__":
    unittest.main()

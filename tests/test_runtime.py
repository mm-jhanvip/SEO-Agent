import os
import re
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from dotenv import dotenv_values
from streamlit.testing.v1 import AppTest

from app.graph.workflow import seo_workflow
from app.schemas import Analysis, Enhancement, Rewrite
from app.services.scorer import check_seo, fallback_seo_elements
from app.services.seo_free import research


ROOT = Path(__file__).resolve().parents[1]
SAMPLE_TEXT = (
    "# Case Study: Acme\n\nAcme achieved 15% growth.\n\n"
    + " ".join(["details"] * 500)
)
RESEARCH = {
    "suggestions": [],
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
        self.assertTrue(result["enhancement"]["rewritten_sections"])
        for call in invoke.call_args_list:
            payload = call.args[2]
            self.assertLessEqual(len(payload["headings"]), 15)
            self.assertLessEqual(len(payload["intro"].split()), 250)
            self.assertLessEqual(len(payload["tail"].split()), 200)
            self.assertLessEqual(len(payload["competitors"]), 3)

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


if __name__ == "__main__":
    unittest.main()

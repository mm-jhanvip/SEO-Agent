import unittest
from unittest.mock import patch

from streamlit.testing.v1 import AppTest

from app.services.case_study_page import (
    TEMPLATE_PATH,
    _logo_coverage,
    build_case_study_page_markdown,
)

ROOT = TEMPLATE_PATH.parents[2]

SOURCE = (
    "Enterprise Analytics Modernization with Microsoft Fabric\n"
    "A not-for-profit group used Microsoft Fabric and Power BI.\n"
    "The team unified KPI reporting with a Lakehouse using Azure Logic Apps "
    "and HTML email templates.\n"
    "The approach used Bronze, Silver, and Gold layers."
)


class CaseStudyPageTests(unittest.TestCase):
    def test_logo_names_match_case_insensitively_and_keep_unmatched_names(self):
        self.assertEqual(
            _logo_coverage(["Azure Logic Apps", "Custom integration"]),
            (["Azure Logic Apps"], ["Custom integration"]),
        )

    def test_template_has_all_required_sections(self):
        template = TEMPLATE_PATH.read_text(encoding="utf-8")
        for heading in (
            "## 1. Collect and verify source information",
            "## 2. Create or update the route page",
            "## 3. Add the case-study listing card",
            "## 4. Register the route",
            "## 5. Final checks",
        ):
            with self.subTest(heading=heading):
                self.assertIn(heading, template)

    def test_generated_brief_uses_source_evidence_and_template_patterns(self):
        document = {
            "filename": "analytics.docx",
            "text": SOURCE,
            "headings": [
                {
                    "level": "h1",
                    "text": "Enterprise Analytics Modernization with Microsoft Fabric",
                }
            ],
        }
        enhancement = {
            "meta_title": "Enterprise Analytics Modernization Case Study",
            "meta_description": (
                "A not-for-profit group used Microsoft Fabric and Power BI to unify "
                "KPI reporting with a Lakehouse."
            ),
            "slug": "enterprise-analytics-modernization",
            "case_study_page": {
                "client": {
                    "text": "a not-for-profit group",
                    "source_evidence": "A not-for-profit group",
                },
                "industry": {
                    "text": "Non-Profit",
                    "source_evidence": "not-for-profit group",
                },
                "technologies": [
                    {"text": "Microsoft Fabric", "source_evidence": "Microsoft Fabric"},
                    {"text": "Power BI", "source_evidence": "Power BI"},
                    {"text": "Azure Logic Apps", "source_evidence": "Azure Logic Apps"},
                    {
                        "text": "HTML email templates",
                        "source_evidence": "HTML email templates",
                    },
                    {"text": "ImaginaryDB", "source_evidence": "ImaginaryDB"},
                ],
                "project_overview": {
                    "text": "The project unified KPI reporting with a Lakehouse.",
                    "source_evidence": "unified KPI reporting with a Lakehouse",
                },
                "challenge": {},
                "solution": {
                    "text": "The team used Bronze, Silver, and Gold layers.",
                    "source_evidence": "Bronze, Silver, and Gold layers",
                },
                "results": [
                    {
                        "text": "Unified KPI reporting.",
                        "source_evidence": "unified KPI reporting",
                    }
                ],
                "features": [],
                "approach": {},
                "before_state": {},
                "after_state": {},
                "delivery_phases": [],
                "listing_summary": {
                    "text": "The solution unified KPI reporting with a Lakehouse.",
                    "source_evidence": "unified KPI reporting with a Lakehouse",
                },
            },
        }

        markdown = build_case_study_page_markdown(document, enhancement)

        self.assertIn(
            "Page title: Enterprise Analytics Modernization with Microsoft Fabric",
            markdown,
        )
        self.assertIn("Route slug: enterprise-analytics-modernization", markdown)
        self.assertIn(
            'import PortfolioDetailLayout from "@/components/layout/PortfolioDetailLayout";',
            markdown,
        )
        self.assertIn('alternates: withMarkdownAlternate(PAGE_PATH)', markdown)
        self.assertIn('filters: ["msbi"]', markdown)
        self.assertNotIn("ImaginaryDB", markdown)
        self.assertIn(
            "Technologies with exact logo keys: Microsoft Fabric, Power BI, Azure Logic Apps",
            markdown,
        )
        self.assertIn(
            "Technologies without exact logo keys (preserved; monogram fallback): HTML email templates",
            markdown,
        )
        self.assertIn('"HTML email templates"', markdown)
        self.assertNotIn("image={", markdown)
        self.assertIn(
            'image: "", // Select and verify an existing image under public/.',
            markdown,
        )
        self.assertIn('section: "Case Studies"', markdown)
        self.assertIn(
            "- [ ] Confirm every image path exists under `public/`;", markdown
        )

    def test_unsupported_content_stays_blank(self):
        markdown = build_case_study_page_markdown(
            {
                "filename": "unknown.md",
                "text": "A project with no client or results supplied.",
                "headings": [],
            },
            {
                "slug": "unknown-project",
                "case_study_page": {
                    "client": {
                        "text": "A named enterprise client",
                        "source_evidence": "not present in the source",
                    },
                    "results": [
                        {
                            "text": "Reduced costs by 40%.",
                            "source_evidence": "not present in the source",
                        }
                    ],
                },
            },
        )

        self.assertIn("Client: ", markdown)
        self.assertIn("Results / outcomes: ", markdown)
        self.assertNotIn("A named enterprise client", markdown)
        self.assertNotIn("Reduced costs by 40%", markdown)

    def test_generate_button_runs_existing_workflow_and_marks_page_output(self):
        result = {
            "document": {
                "filename": "sample.md",
                "text": "Sample case study.",
                "word_count": 3,
                "headings": [],
                "links": [],
            },
            "analysis": {},
            "baseline": {"quality_score": 0, "checks": [], "categories": {}},
            "enhancement": {"slug": "sample-case-study"},
            "optimized_case_study": {
                "before_score": 0,
                "after_score": 0,
                "score_delta": 0,
                "applied_rewrites": [],
                "unmatched_rewrites": [],
                "word_count": 3,
                "publish_markdown": "",
                "clean_body_markdown": "",
            },
            "case_study_page_markdown": "# Static Case Study Page Implementation Brief",
            "warnings": [],
            "llm_calls": 2,
        }
        with patch("app.ui.seo_workflow.invoke", return_value=result) as invoke:
            app = (
                AppTest.from_file(str(ROOT / "streamlit_app.py"))
                .run(timeout=30)
            )
            app.file_uploader[0].upload(
                "sample.md",
                b"# Sample case study\n\nSample source copy.",
                "text/markdown",
            ).run(timeout=30)

            self.assertIn(
                "Generate Case Study Page",
                [button.label for button in app.button],
            )
            app.button[1].click().run(timeout=30)

        self.assertFalse(app.exception, app.exception)
        self.assertEqual(invoke.call_count, 1)
        self.assertTrue(app.session_state["seo_result"]["case_study_page_requested"])


if __name__ == "__main__":
    unittest.main()

"""Simple Pydantic schemas for Gemini-compatible structured output."""

from pydantic import BaseModel, Field


class AIOverviewAlignment(BaseModel):
    query: str = ""
    query_relevant: bool = False
    answer_supported: bool = False
    source_evidence: str = ""
    concern: str = ""


class AIOverviewKeywords(BaseModel):
    title_core_terms: list[str] = Field(default_factory=list)
    ai_overview_queries: list[str] = Field(default_factory=list)
    direct_answer_snippets: list[str] = Field(default_factory=list)
    alignment_checks: list[AIOverviewAlignment] = Field(default_factory=list)


class ReadabilityReview(BaseModel):
    summary: str = ""
    strengths: list[str] = Field(default_factory=list)
    improvements: list[str] = Field(default_factory=list)


class Analysis(BaseModel):
    locked_facts: list[str] = Field(default_factory=list)
    intent: str = ""
    primary_keywords: list[str] = Field(default_factory=list)
    secondary_keywords: list[str] = Field(default_factory=list)
    long_tail_keywords: list[str] = Field(default_factory=list)
    failed_items: list[str] = Field(default_factory=list)
    warned_items: list[str] = Field(default_factory=list)
    ai_overview_keywords: AIOverviewKeywords = Field(default_factory=AIOverviewKeywords)
    readability_review: ReadabilityReview = Field(default_factory=ReadabilityReview)


class FAQ(BaseModel):
    question: str
    answer: str


class Rewrite(BaseModel):
    section: str
    location: str = ""
    before: str = ""
    text: str
    why: str = ""


class Enhancement(BaseModel):
    meta_title: str = ""
    meta_description: str = ""
    slug: str = ""
    h1_suggestion: str = ""
    outline: list[str] = Field(default_factory=list)
    faqs: list[FAQ] = Field(default_factory=list)
    image_alt_text: list[str] = Field(default_factory=list)
    internal_links: list[str] = Field(default_factory=list)
    external_links: list[str] = Field(default_factory=list)
    cta: str = ""
    rewritten_sections: list[Rewrite] = Field(default_factory=list)
    score: int = 0
    gap_analysis: list[str] = Field(default_factory=list)

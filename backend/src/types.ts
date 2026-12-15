export type Heading = { level: string; text: string };

export type ParsedDocument = {
  filename: string;
  text: string;
  title: string;
  meta_description: string;
  url_slug: string;
  headings: Heading[];
  links: string[];
  word_count: number;
};

export type SeoCheck = {
  item: string;
  category: string;
  status: "pass" | "warn" | "fail";
  location: string;
  current: string;
  action: string;
  replacement: string;
  detail: string;
};

export type SeoBaseline = {
  checks: SeoCheck[];
  word_count: number;
  readability: number | null;
  signals: {
    numeric_facts: string[];
    h1_count: number;
    heading_count: number;
    heading_hierarchy_valid: boolean;
    sentence_count: number;
    long_sentence_count: number;
    paragraph_count: number;
    long_paragraph_count: number;
  };
  sentence_rewrites: Array<{ location: string; before: string; after: string }>;
};

export type Analysis = {
  locked_facts: string[];
  intent: string;
  primary_keywords: string[];
  secondary_keywords: string[];
  long_tail_keywords: string[];
  failed_items: string[];
  warned_items: string[];
  ai_overview_keywords: {
    title_core_terms: string[];
    ai_overview_queries: string[];
    direct_answer_snippets: string[];
    alignment_checks: Array<{
      query: string;
      query_relevant: boolean;
      answer_supported: boolean;
      source_evidence: string;
      concern: string;
    }>;
    alignment_results?: Array<Record<string, unknown>>;
  };
  readability_review: { summary: string; strengths: string[]; improvements: string[] };
};

export type SourcedText = { text: string; source_evidence: string };
export type CaseStudyPageContent = {
  client: SourcedText;
  industry: SourcedText;
  role_team: SourcedText;
  technologies: SourcedText[];
  project_overview: SourcedText;
  challenge: SourcedText;
  solution: SourcedText;
  results: SourcedText[];
  features: SourcedText[];
  approach: SourcedText;
  before_state: SourcedText;
  after_state: SourcedText;
  delivery_phases: SourcedText[];
  listing_summary: SourcedText;
};

export type Rewrite = {
  section: string;
  location: string;
  before: string;
  text: string;
  why: string;
};

export type ModelScore = { score: number; rationale: string };
export type ModelScoreBreakdown = {
  meta_tags: ModelScore;
  links: ModelScore;
  readability: ModelScore;
  content_quality: ModelScore;
  content_structure: ModelScore;
};

export type Enhancement = {
  meta_title: string;
  meta_description: string;
  slug: string;
  h1_suggestion: string;
  outline: string[];
  faqs: Array<{ question: string; answer: string }>;
  image_alt_text: string[];
  internal_links: string[];
  external_links: string[];
  cta: string;
  rewritten_sections: Rewrite[];
  case_study_page: CaseStudyPageContent;
  score?: number;
  score_breakdown?: ModelScoreBreakdown;
  gap_analysis: string[];
  token_usage?: TokenUsage;
  fallback_reason?: string;
};

export type TokenUsage = {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
};

export type ResearchResult = {
  query: string;
  title: string;
  title_terms: {
    core_topic: string;
    technology_service: string;
    outcome: string;
    title_core_terms: string[];
  };
  title_trigger_queries: string[];
  suggestions: string[];
  competitors: Array<{ url: string; headings: Heading[] }>;
  warnings: string[];
};

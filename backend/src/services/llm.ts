import { z } from "zod";
import type { TokenUsage } from "../types.js";

const alignmentSchema = z.object({
  query: z.string().default(""),
  query_relevant: z.boolean().default(false),
  answer_supported: z.boolean().default(false),
  source_evidence: z.string().default(""),
  concern: z.string().default(""),
});
const analysisSchema = z.object({
  locked_facts: z.array(z.string()).default([]),
  intent: z.string().default(""),
  primary_keywords: z.array(z.string()).default([]),
  secondary_keywords: z.array(z.string()).default([]),
  long_tail_keywords: z.array(z.string()).default([]),
  failed_items: z.array(z.string()).default([]),
  warned_items: z.array(z.string()).default([]),
  ai_overview_keywords: z.object({
    title_core_terms: z.array(z.string()).default([]),
    ai_overview_queries: z.array(z.string()).default([]),
    direct_answer_snippets: z.array(z.string()).default([]),
    alignment_checks: z.array(alignmentSchema).default([]),
  }).default({}),
  readability_review: z.object({
    summary: z.string().default(""),
    strengths: z.array(z.string()).default([]),
    improvements: z.array(z.string()).default([]),
  }).default({}),
});
const sourcedTextSchema = z.object({
  text: z.string().default(""),
  source_evidence: z.string().default(""),
});
const caseStudyPageSchema = z.object({
  client: sourcedTextSchema.default({}),
  industry: sourcedTextSchema.default({}),
  role_team: sourcedTextSchema.default({}),
  technologies: z.array(sourcedTextSchema).default([]),
  project_overview: sourcedTextSchema.default({}),
  challenge: sourcedTextSchema.default({}),
  solution: sourcedTextSchema.default({}),
  results: z.array(sourcedTextSchema).default([]),
  features: z.array(sourcedTextSchema).default([]),
  approach: sourcedTextSchema.default({}),
  before_state: sourcedTextSchema.default({}),
  after_state: sourcedTextSchema.default({}),
  delivery_phases: z.array(sourcedTextSchema).default([]),
  listing_summary: sourcedTextSchema.default({}),
});
const modelScoreSchema = z.object({
  score: z.number().int().min(0).max(100),
  rationale: z.string().trim().min(1),
});
const modelScoreBreakdownSchema = z.object({
  meta_tags: modelScoreSchema,
  links: modelScoreSchema,
  readability: modelScoreSchema,
  content_quality: modelScoreSchema,
  content_structure: modelScoreSchema,
});
const enhancementSchema = z.object({
  meta_title: z.string().default(""),
  meta_description: z.string().default(""),
  slug: z.string().default(""),
  h1_suggestion: z.string().default(""),
  outline: z.array(z.string()).default([]),
  faqs: z.array(z.object({ question: z.string().default(""), answer: z.string().default("") })).default([]),
  image_alt_text: z.array(z.string()).default([]),
  internal_links: z.array(z.string()).default([]),
  external_links: z.array(z.string()).default([]),
  cta: z.string().default(""),
  rewritten_sections: z.array(z.object({
    section: z.string().default(""),
    location: z.string().default(""),
    before: z.string().default(""),
    text: z.string().default(""),
    why: z.string().default(""),
  })).default([]),
  case_study_page: caseStudyPageSchema.default({}),
  score_breakdown: modelScoreBreakdownSchema,
  gap_analysis: z.array(z.string()).default([]),
});

type ModelSchema = "analysis" | "enhancement";

const sourcedTextJson = {
  type: "object",
  properties: { text: { type: "string" }, source_evidence: { type: "string" } },
};
const pageJsonSchema = {
  type: "object",
  properties: {
    client: sourcedTextJson, industry: sourcedTextJson, role_team: sourcedTextJson,
    technologies: { type: "array", items: sourcedTextJson },
    project_overview: sourcedTextJson, challenge: sourcedTextJson, solution: sourcedTextJson,
    results: { type: "array", items: sourcedTextJson }, features: { type: "array", items: sourcedTextJson },
    approach: sourcedTextJson, before_state: sourcedTextJson, after_state: sourcedTextJson,
    delivery_phases: { type: "array", items: sourcedTextJson }, listing_summary: sourcedTextJson,
  },
};
const modelScoreJsonSchema = {
  type: "object",
  properties: {
    score: { type: "integer", minimum: 0, maximum: 100 },
    rationale: { type: "string" },
  },
  required: ["score", "rationale"],
};
const modelScoreBreakdownJsonSchema = {
  type: "object",
  properties: {
    meta_tags: modelScoreJsonSchema,
    links: modelScoreJsonSchema,
    readability: modelScoreJsonSchema,
    content_quality: modelScoreJsonSchema,
    content_structure: modelScoreJsonSchema,
  },
  required: ["meta_tags", "links", "readability", "content_quality", "content_structure"],
};
const analysisJsonSchema = {
  type: "object",
  properties: {
    locked_facts: { type: "array", items: { type: "string" } },
    intent: { type: "string" },
    primary_keywords: { type: "array", items: { type: "string" } },
    secondary_keywords: { type: "array", items: { type: "string" } },
    long_tail_keywords: { type: "array", items: { type: "string" } },
    failed_items: { type: "array", items: { type: "string" } },
    warned_items: { type: "array", items: { type: "string" } },
    ai_overview_keywords: {
      type: "object",
      properties: {
        title_core_terms: { type: "array", items: { type: "string" } },
        ai_overview_queries: { type: "array", items: { type: "string" } },
        direct_answer_snippets: { type: "array", items: { type: "string" } },
        alignment_checks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              query: { type: "string" }, query_relevant: { type: "boolean" },
              answer_supported: { type: "boolean" }, source_evidence: { type: "string" },
              concern: { type: "string" },
            },
          },
        },
      },
    },
    readability_review: {
      type: "object",
      properties: {
        summary: { type: "string" },
        strengths: { type: "array", items: { type: "string" } },
        improvements: { type: "array", items: { type: "string" } },
      },
    },
  },
};
const enhancementJsonSchema = {
  type: "object",
  properties: {
    meta_title: { type: "string" }, meta_description: { type: "string" }, slug: { type: "string" },
    h1_suggestion: { type: "string" }, outline: { type: "array", items: { type: "string" } },
    faqs: { type: "array", items: { type: "object", properties: { question: { type: "string" }, answer: { type: "string" } } } },
    image_alt_text: { type: "array", items: { type: "string" } },
    internal_links: { type: "array", items: { type: "string" } },
    external_links: { type: "array", items: { type: "string" } }, cta: { type: "string" },
    rewritten_sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          section: { type: "string" }, location: { type: "string" }, before: { type: "string" },
          text: { type: "string" }, why: { type: "string" },
        },
      },
    },
    case_study_page: pageJsonSchema,
    score_breakdown: modelScoreBreakdownJsonSchema,
    gap_analysis: { type: "array", items: { type: "string" } },
  },
  required: ["score_breakdown"],
};

function geminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const converted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "type" && typeof value === "string") converted[key] = value.toUpperCase();
    else if (Array.isArray(value)) converted[key] = value.map((item) =>
      item && typeof item === "object" ? geminiSchema(item as Record<string, unknown>) : item);
    else if (value && typeof value === "object") converted[key] = geminiSchema(value as Record<string, unknown>);
    else converted[key] = value;
  }
  return converted;
}

function usage(input: number, output: number): TokenUsage {
  return { input_tokens: input, output_tokens: output, total_tokens: input + output };
}

function parseJson(text: string): unknown {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(clean);
  } catch (error) {
    throw new Error(`The language model returned invalid structured JSON: ${error instanceof Error ? error.message : "parse failure"}`);
  }
}

export async function callStructured<T>(
  schemaName: ModelSchema,
  systemPrompt: string,
  payload: Record<string, unknown>,
): Promise<{ result: T; usage: TokenUsage }> {
  const provider = (process.env.LLM_PROVIDER || "gemini").toLowerCase();
  const jsonSchema = schemaName === "analysis" ? analysisJsonSchema : enhancementJsonSchema;
  const validator = schemaName === "analysis" ? analysisSchema : enhancementSchema;
  const input = JSON.stringify(payload);
  let raw: unknown;
  let tokenUsage: TokenUsage;

  if (provider === "gemini") {
    const key = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
    if (!key) throw new Error("Set GEMINI_API_KEY or GOOGLE_API_KEY in the server .env file.");
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(Number(process.env.LLM_TIMEOUT_MS) || 90000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: input }] }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 4096,
          responseMimeType: "application/json",
          responseSchema: geminiSchema(jsonSchema),
        },
      }),
    });
    if (!response.ok) throw new Error(`Gemini request failed with HTTP ${response.status}.`);
    const responseData: unknown = await response.json();
    if (!responseData || typeof responseData !== "object") throw new Error("Gemini returned an empty response.");
    const data = responseData as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
    if (!text) throw new Error("Gemini returned no structured content.");
    raw = parseJson(text);
    tokenUsage = usage(data.usageMetadata?.promptTokenCount ?? 0, data.usageMetadata?.candidatesTokenCount ?? 0);
  } else if (provider === "ollama") {
    const base = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(Number(process.env.LLM_TIMEOUT_MS) || 90000),
      body: JSON.stringify({
        model: process.env.OLLAMA_MODEL || "qwen2.5:7b",
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: input }],
        format: jsonSchema,
        stream: false,
        options: { temperature: 0 },
      }),
    });
    if (!response.ok) throw new Error(`Ollama request failed with HTTP ${response.status}.`);
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") throw new Error("Ollama returned an empty response.");
    const result = data as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number };
    if (!result.message?.content) throw new Error("Ollama returned no structured content.");
    raw = parseJson(result.message.content);
    tokenUsage = usage(result.prompt_eval_count ?? 0, result.eval_count ?? 0);
  } else {
    throw new Error("LLM_PROVIDER must be either 'ollama' or 'gemini'.");
  }

  const parsed = validator.safeParse(raw);
  if (!parsed.success) throw new Error(`Structured response validation failed: ${parsed.error.issues[0]?.message ?? "invalid response"}`);
  return { result: parsed.data as T, usage: tokenUsage };
}

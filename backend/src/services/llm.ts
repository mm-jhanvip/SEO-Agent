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
    faqs: {
      type: "array",
      items: {
        type: "object",
        properties: { question: { type: "string" }, answer: { type: "string" } },
        required: ["question", "answer"],
      },
    },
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
        required: ["section", "location", "before", "text", "why"],
      },
    },
    case_study_page: pageJsonSchema,
    score_breakdown: modelScoreBreakdownJsonSchema,
    gap_analysis: { type: "array", items: { type: "string" } },
  },
  required: ["meta_title", "meta_description", "slug", "h1_suggestion", "faqs", "rewritten_sections", "cta", "score_breakdown"],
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

type GeminiKeyEntry = { id: string; key: string };

const DEPRECATED_MODELS_RE = /^(?:gemini-1\.5-|gemini-2\.0-|gemini-pro$)/i;
const PLACEHOLDER_KEY_RE = /^(?:my|your|placeholder|replace|changeme|example)[_-]?/i;
const DEFAULT_FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-4-hydrogen"];

const geminiPoolState = {
  slotInFlight: new Map<string, number>(),
  keyInFlight: new Map<string, number>(),
  modelInFlight: new Map<string, number>(),
  slotCooldownUntil: new Map<string, number>(),
  keyCooldownUntil: new Map<string, number>(),
  modelCooldownUntil: new Map<string, number>(),
  rrCursor: 0,
};

export function resetGeminiPoolState(): void {
  geminiPoolState.slotInFlight.clear();
  geminiPoolState.keyInFlight.clear();
  geminiPoolState.modelInFlight.clear();
  geminiPoolState.slotCooldownUntil.clear();
  geminiPoolState.keyCooldownUntil.clear();
  geminiPoolState.modelCooldownUntil.clear();
  geminiPoolState.rrCursor = 0;
}

function splitEnvList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function isUsableApiKey(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length < 10) return false;
  if (PLACEHOLDER_KEY_RE.test(trimmed)) return false;
  return true;
}

export function resolveGeminiApiKeys(): GeminiKeyEntry[] {
  const rawKeys: string[] = [
    ...splitEnvList(process.env.GEMINI_API_KEYS),
    ...(process.env.GEMINI_API_KEY ? [process.env.GEMINI_API_KEY] : []),
  ];
  for (let index = 1; index <= 10; index += 1) {
    const k = process.env[`GEMINI_API_KEY_${index}`];
    if (k) rawKeys.push(k);
  }
  rawKeys.push(
    ...splitEnvList(process.env.GOOGLE_API_KEYS),
    ...(process.env.GOOGLE_API_KEY ? [process.env.GOOGLE_API_KEY] : []),
  );
  for (let index = 1; index <= 10; index += 1) {
    const k = process.env[`GOOGLE_API_KEY_${index}`];
    if (k) rawKeys.push(k);
  }

  const seen = new Set<string>();
  const entries: GeminiKeyEntry[] = [];
  for (const raw of rawKeys) {
    const trimmed = raw.trim();
    if (!isUsableApiKey(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    entries.push({ id: `key#${entries.length + 1}`, key: trimmed });
  }
  return entries;
}

export function resolveGeminiModels(): string[] {
  const configured = [
    ...splitEnvList(process.env.GEMINI_MODELS),
    ...(process.env.GEMINI_MODEL?.trim() ? [process.env.GEMINI_MODEL.trim()] : []),
    ...splitEnvList(process.env.GEMINI_FALLBACK_MODELS),
    ...DEFAULT_FALLBACK_MODELS,
  ];
  const seen = new Set<string>();
  const models: string[] = [];
  for (const model of configured) {
    const clean = model.replace(/^models\//i, "").trim();
    if (!clean || DEPRECATED_MODELS_RE.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    models.push(clean);
  }
  return models;
}

function slotKey(keyId: string, model: string): string {
  return `${keyId}::${model}`;
}

function adjustCount(map: Map<string, number>, key: string, delta: number): void {
  const next = Math.max(0, (map.get(key) ?? 0) + delta);
  if (next === 0) map.delete(key);
  else map.set(key, next);
}

function rankGeminiCandidates(keys: GeminiKeyEntry[], models: string[], now: number) {
  const cursor = geminiPoolState.rrCursor;
  geminiPoolState.rrCursor = (cursor + 1) % Math.max(1, keys.length);

  type Candidate = {
    keyEntry: GeminiKeyEntry;
    model: string;
    keyIndex: number;
    modelIndex: number;
    cooledDown: boolean;
    cooldownRemaining: number;
    slotBusy: number;
    keyBusy: number;
    modelBusy: number;
  };

  const candidates: Candidate[] = [];
  for (let modelIndex = 0; modelIndex < models.length; modelIndex += 1) {
    const model = models[modelIndex];
    for (let keyIndex = 0; keyIndex < keys.length; keyIndex += 1) {
      const keyEntry = keys[keyIndex];
      const sk = slotKey(keyEntry.id, model);
      const cooldownUntil = Math.max(
        geminiPoolState.slotCooldownUntil.get(sk) ?? 0,
        geminiPoolState.keyCooldownUntil.get(keyEntry.id) ?? 0,
        geminiPoolState.modelCooldownUntil.get(model) ?? 0,
      );
      candidates.push({
        keyEntry,
        model,
        keyIndex,
        modelIndex,
        cooledDown: cooldownUntil > now,
        cooldownRemaining: Math.max(0, cooldownUntil - now),
        slotBusy: geminiPoolState.slotInFlight.get(sk) ?? 0,
        keyBusy: geminiPoolState.keyInFlight.get(keyEntry.id) ?? 0,
        modelBusy: geminiPoolState.modelInFlight.get(model) ?? 0,
      });
    }
  }

  candidates.sort((left, right) => {
    if (left.cooledDown !== right.cooledDown) return left.cooledDown ? 1 : -1;
    if (left.cooledDown && right.cooledDown && left.cooldownRemaining !== right.cooldownRemaining) {
      return left.cooldownRemaining - right.cooldownRemaining;
    }
    const leftOccupied = left.slotBusy > 0 ? 1 : 0;
    const rightOccupied = right.slotBusy > 0 ? 1 : 0;
    if (leftOccupied !== rightOccupied) return leftOccupied - rightOccupied;
    if (left.keyBusy !== right.keyBusy) return left.keyBusy - right.keyBusy;
    if (left.modelBusy !== right.modelBusy) return left.modelBusy - right.modelBusy;
    if (left.slotBusy !== right.slotBusy) return left.slotBusy - right.slotBusy;
    if (left.modelIndex !== right.modelIndex) return left.modelIndex - right.modelIndex;
    const leftRr = (left.keyIndex - cursor + keys.length) % keys.length;
    const rightRr = (right.keyIndex - cursor + keys.length) % keys.length;
    return leftRr - rightRr;
  });

  return candidates;
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue.trim());
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(120_000, seconds * 1000);
  const parsedDate = Date.parse(headerValue);
  if (Number.isFinite(parsedDate)) {
    const diff = parsedDate - Date.now();
    if (diff > 0) return Math.min(120_000, diff);
  }
  return null;
}

async function callGeminiWithFailover(
  systemPrompt: string,
  input: string,
  jsonSchema: Record<string, unknown>,
): Promise<{ raw: unknown; usage: TokenUsage; modelUsed: string; keySlot: string }> {
  const keys = resolveGeminiApiKeys();
  if (!keys.length) {
    throw new Error("Set a valid GEMINI_API_KEY, GEMINI_API_KEYS, or GOOGLE_API_KEY in Secrets or the server .env file.");
  }
  const models = resolveGeminiModels();
  if (!models.length) {
    throw new Error("No valid Gemini models are configured. Set GEMINI_MODEL or GEMINI_MODELS.");
  }

  const candidates = rankGeminiCandidates(keys, models, Date.now());
  const timeoutMs = Number(process.env.LLM_TIMEOUT_MS) || 90000;
  const skipKeys = new Set<string>();
  const skipModels = new Set<string>();
  const attemptErrors: string[] = [];

  for (const candidate of candidates) {
    const { keyEntry, model } = candidate;
    if (skipKeys.has(keyEntry.id) || skipModels.has(model)) continue;

    const sk = slotKey(keyEntry.id, model);
    adjustCount(geminiPoolState.slotInFlight, sk, 1);
    adjustCount(geminiPoolState.keyInFlight, keyEntry.id, 1);
    adjustCount(geminiPoolState.modelInFlight, model, 1);

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
        responseSchema: geminiSchema(jsonSchema),
      };
      if (!model.startsWith("gemini-4")) {
        generationConfig.temperature = 0;
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": keyEntry.key,
          "user-agent": "aistudio-build",
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: input }] }],
          generationConfig,
        }),
      });

      if (!response.ok) {
        let detail = "";
        try {
          const errBody = (await response.json()) as { error?: { message?: string; status?: string } };
          if (errBody?.error?.message) detail = errBody.error.message;
        } catch {
          // ignore error body parse failure
        }

        const retryAfterMs = parseRetryAfterMs(response.headers?.get?.("retry-after") ?? null);
        const now = Date.now();
        const isInvalidKey = response.status === 401
          || response.status === 403
          || (response.status === 400 && /api[_\s-]*key|permission|unauthorized/i.test(detail));
        const isRateLimited = response.status === 429 || /resource_exhausted|quota|rate.?limit/i.test(detail);
        const isOverloaded = response.status === 500 || response.status === 502 || response.status === 503 || response.status === 504 || /overloaded|unavailable/i.test(detail);
        const isModelNotFound = response.status === 404 || /not found|not supported/i.test(detail);

        if (isInvalidKey) {
          geminiPoolState.keyCooldownUntil.set(keyEntry.id, now + 5 * 60_000);
          skipKeys.add(keyEntry.id);
        } else if (isModelNotFound) {
          geminiPoolState.modelCooldownUntil.set(model, now + 10 * 60_000);
          skipModels.add(model);
        } else if (isRateLimited) {
          geminiPoolState.slotCooldownUntil.set(sk, now + (retryAfterMs ?? 30_000));
        } else if (isOverloaded) {
          geminiPoolState.slotCooldownUntil.set(sk, now + (retryAfterMs ?? 15_000));
        }

        const summary = `${model}/${keyEntry.id} HTTP ${response.status}${detail ? `: ${detail}` : ""}`;
        attemptErrors.push(summary);
        if (isInvalidKey || isRateLimited || isOverloaded || isModelNotFound) {
          console.warn(`Gemini failover triggered (${summary}); routing to next available model/key.`);
          continue;
        }
        throw new Error(`Gemini request failed with HTTP ${response.status}.${detail ? ` ${detail}` : ""}`);
      }

      const responseData: unknown = await response.json();
      if (!responseData || typeof responseData !== "object") {
        attemptErrors.push(`${model}/${keyEntry.id}: empty response`);
        geminiPoolState.slotCooldownUntil.set(sk, Date.now() + 10_000);
        continue;
      }
      const data = responseData as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
      if (!text) {
        attemptErrors.push(`${model}/${keyEntry.id}: no structured content`);
        geminiPoolState.slotCooldownUntil.set(sk, Date.now() + 10_000);
        continue;
      }

      const raw = parseJson(text);
      return {
        raw,
        usage: usage(data.usageMetadata?.promptTokenCount ?? 0, data.usageMetadata?.candidatesTokenCount ?? 0),
        modelUsed: model,
        keySlot: keyEntry.id,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown network error";
      const isTransient = error instanceof Error
        && (error.name === "TimeoutError"
          || error.name === "AbortError"
          || error.name === "TypeError"
          || /timeout|network|fetch failed|econnreset|socket|invalid structured json/i.test(message));
      if (isTransient) {
        geminiPoolState.slotCooldownUntil.set(sk, Date.now() + 15_000);
        attemptErrors.push(`${model}/${keyEntry.id}: ${message}`);
        console.warn(`Gemini failover triggered (${model}/${keyEntry.id}: ${message}); routing to next available model/key.`);
        continue;
      }
      throw error;
    } finally {
      adjustCount(geminiPoolState.slotInFlight, sk, -1);
      adjustCount(geminiPoolState.keyInFlight, keyEntry.id, -1);
      adjustCount(geminiPoolState.modelInFlight, model, -1);
    }
  }

  throw new Error(`All configured Gemini models and API keys are currently busy or unavailable (${attemptErrors.slice(0, 4).join(" | ")}).`);
}

export async function callStructured<T>(
  schemaName: ModelSchema,
  systemPrompt: string,
  payload: Record<string, unknown>,
): Promise<{ result: T; usage: TokenUsage; modelUsed?: string; keySlot?: string }> {
  const provider = (process.env.LLM_PROVIDER || "gemini").toLowerCase();
  const jsonSchema = schemaName === "analysis" ? analysisJsonSchema : enhancementJsonSchema;
  const validator = schemaName === "analysis" ? analysisSchema : enhancementSchema;
  const input = JSON.stringify(payload);
  let raw: unknown;
  let tokenUsage: TokenUsage;
  let modelUsed: string | undefined;
  let keySlot: string | undefined;

  if (provider === "gemini") {
    const response = await callGeminiWithFailover(systemPrompt, input, jsonSchema);
    raw = response.raw;
    tokenUsage = response.usage;
    modelUsed = response.modelUsed;
    keySlot = response.keySlot;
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
  if (schemaName === "enhancement" && parsed.data && typeof parsed.data === "object" && "faqs" in parsed.data && Array.isArray(parsed.data.faqs)) {
    parsed.data.faqs = parsed.data.faqs.map((faq) => {
      if (!faq.answer && /"\s*,\s*"answer"\s*:\s*"/i.test(faq.question)) {
        const parts = faq.question.split(/"\s*,\s*"answer"\s*:\s*"/i);
        return {
          question: parts[0].replace(/^"+|"+$/g, "").trim(),
          answer: parts.slice(1).join("").replace(/^"+|"+$/g, "").trim(),
        };
      }
      return faq;
    });
  }
  return { result: parsed.data as T, usage: tokenUsage, modelUsed, keySlot };
}

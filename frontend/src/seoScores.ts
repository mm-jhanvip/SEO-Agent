export const SEO_SCORE_CATEGORIES = [
  { key: "Metadata", modelKey: "meta_tags", label: "Meta Tags" },
  { key: "Links", modelKey: "links", label: "Links" },
  { key: "Readability", modelKey: "readability", label: "Readability" },
  { key: "Content", modelKey: "content_quality", label: "Content Quality" },
  { key: "Structure", modelKey: "content_structure", label: "Content Structure" },
] as const;

export type SeoScoreCategory = {
  key: (typeof SEO_SCORE_CATEGORIES)[number]["key"];
  label: (typeof SEO_SCORE_CATEGORIES)[number]["label"];
  score: number | null;
  rationale: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function getSeoScoreBreakdown(
  modelScoreValue: unknown,
  modelBreakdownValue: unknown,
): { overall: number | null; categories: SeoScoreCategory[] } {
  const modelBreakdown = isRecord(modelBreakdownValue) ? modelBreakdownValue : {};

  return {
    overall: finiteNumber(modelScoreValue),
    categories: SEO_SCORE_CATEGORIES.map(({ key, modelKey, label }) => {
      const category = isRecord(modelBreakdown[modelKey]) ? modelBreakdown[modelKey] : {};
      return {
        key,
        label,
        score: finiteNumber(category.score),
        rationale: typeof category.rationale === "string" && category.rationale.trim()
          ? category.rationale.trim()
          : null,
      };
    }),
  };
}

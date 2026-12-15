import { describe, expect, it } from "vitest";
import { getSeoScoreBreakdown } from "./seoScores";

describe("SEO score breakdown", () => {
  it("uses model-generated scores and maps all five categories to UI labels", () => {
    const result = getSeoScoreBreakdown(78, {
      meta_tags: { score: 60, rationale: "Title is relevant but the description is missing." },
      links: { score: 50, rationale: "Few source links were extracted." },
      readability: { score: 90, rationale: "Sentences are concise and paragraphs are scannable." },
      content_quality: { score: 80, rationale: "The case study includes useful, supported results." },
      content_structure: { score: 90, rationale: "Headings form a clear hierarchy." },
    });

    expect(result.overall).toBe(78);
    expect(result.categories.map(({ label, score, rationale }) => [label, score, rationale])).toEqual([
      ["Meta Tags", 60, "Title is relevant but the description is missing."],
      ["Links", 50, "Few source links were extracted."],
      ["Readability", 90, "Sentences are concise and paragraphs are scannable."],
      ["Content Quality", 80, "The case study includes useful, supported results."],
      ["Content Structure", 90, "Headings form a clear hierarchy."],
    ]);
  });

  it("does not substitute static scores when model scoring is unavailable", () => {
    const result = getSeoScoreBreakdown(undefined, {
      Metadata: { score: 100 },
      Links: { score: 100 },
    });

    expect(result.overall).toBeNull();
    expect(result.categories.every(({ score }) => score === null)).toBe(true);
  });

  it("preserves a model score of zero", () => {
    expect(getSeoScoreBreakdown(0, {}).overall).toBe(0);
  });
});

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { load } from "cheerio";
import type { Heading, ParsedDocument, ResearchResult } from "../types.js";

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "by", "for", "from", "how", "in", "is",
  "of", "on", "or", "the", "this", "to", "what", "when", "where", "which", "with",
]);

function cleanTerms(value: string): string[] {
  return [...new Set(value.toLowerCase().match(/[a-z0-9+#.]+/g) ?? [])]
    .filter((term) => term.length > 1 && !STOP_WORDS.has(term));
}

function titleSignals(title: string, filename: string) {
  const fileTitle = filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  const combined = `${title} ${fileTitle}`;
  const terms = cleanTerms(combined);
  const outcomes = terms.filter((term) => /\d|%/.test(term) || /growth|revenue|cost|speed|reduction|increase|improved|saved|efficiency/.test(term));
  const technology = terms.find((term) => /aws|azure|react|python|sql|ai|cloud|salesforce|power|microsoft|google|node/.test(term)) ?? "";
  const coreTopic = terms.filter((term) => term !== technology && !outcomes.includes(term)).slice(0, 5).join(" ");
  return {
    core_topic: coreTopic || title || fileTitle,
    technology_service: technology,
    outcome: outcomes.join(" "),
    title_core_terms: terms.slice(0, 12),
  };
}

function buildQueries(signals: ReturnType<typeof titleSignals>): string[] {
  const topic = signals.core_topic.trim();
  if (!topic) return [];
  const values = [
    `how to ${topic}`,
    `what is ${topic}`,
    `${topic} benefits`,
    `${topic} best practices`,
    signals.technology_service ? `${topic} ${signals.technology_service} architecture` : `${topic} architecture`,
    signals.technology_service ? `${signals.technology_service} vs alternatives for ${topic}` : `${topic} vs alternatives`,
    signals.outcome ? `how to achieve ${signals.outcome} with ${topic}` : `${topic} implementation`,
    `${topic} case study`,
  ];
  return [...new Set(values)].slice(0, 8);
}

function privateAddress(address: string): boolean {
  if (address === "::1" || address.toLowerCase().startsWith("fc") || address.toLowerCase().startsWith("fd") || address.toLowerCase().startsWith("fe80:")) return true;
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return parts[0] === 10 || parts[0] === 127 || parts[0] === 0
    || (parts[0] === 169 && parts[1] === 254)
    || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    || (parts[0] === 192 && parts[1] === 168)
    || (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127);
}

async function publicHttpUrl(raw: string): Promise<URL | null> {
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    if (url.port && url.port !== "80" && url.port !== "443") return null;
    if (url.hostname === "localhost" || url.hostname.endsWith(".local")) return null;
    if (isIP(url.hostname)) return privateAddress(url.hostname) ? null : url;
    const records = await lookup(url.hostname, { all: true, verbatim: true });
    if (!records.length || records.some((item) => privateAddress(item.address))) return null;
    return url;
  } catch {
    return null;
  }
}

function resultUrl(raw: string): string {
  try {
    const url = new URL(raw, "https://html.duckduckgo.com");
    const redirected = url.searchParams.get("uddg");
    return redirected ? decodeURIComponent(redirected) : url.href;
  } catch {
    return "";
  }
}

async function competitorHeadings(rawUrl: string, timeoutMs: number): Promise<Heading[]> {
  const url = await publicHttpUrl(rawUrl);
  if (!url) return [];
  const response = await fetch(url, {
    headers: { "User-Agent": "SEO-Agent/1.0 (+public-page metadata research)" },
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return [];
  const html = await response.text();
  const $ = load(html.slice(0, 1_500_000));
  return $("h1,h2,h3").toArray().map((element) => ({
    level: element.tagName.toLowerCase(),
    text: $(element).text().replace(/\s+/g, " ").trim(),
  })).filter((heading) => heading.text).slice(0, 15);
}

export async function research(document: ParsedDocument, sitemapUrls: string[] = []): Promise<ResearchResult> {
  const query = document.headings.find((item) => item.level === "h1")?.text.trim()
    || document.title.trim()
    || document.headings.find((item) => item.level === "h2")?.text.trim()
    || document.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  const titleTerms = titleSignals(query, document.filename);
  const titleTriggerQueries = buildQueries(titleTerms);
  const warnings: string[] = [];
  const timeoutMs = Math.max(1000, Number(process.env.RESEARCH_TIMEOUT_MS) || 5000);
  const suggestions: string[] = [];
  await Promise.all(titleTriggerQueries.map(async (trigger) => {
    try {
      const endpoint = new URL("https://suggestqueries.google.com/complete/search");
      endpoint.searchParams.set("client", "firefox");
      endpoint.searchParams.set("q", trigger);
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      if (Array.isArray(payload) && Array.isArray(payload[1])) {
        suggestions.push(...payload[1].filter((item): item is string => typeof item === "string").slice(0, 5));
      }
    } catch (error) {
      const detail = error instanceof Error && error.message.startsWith("HTTP ") ? error.message : "request timed out or failed";
      warnings.push(`Google Suggest research for "${trigger}" was unavailable (${detail}).`);
    }
  }));
  const uniqueSuggestions = [...new Set(suggestions)].slice(0, 40);

  const competitors: ResearchResult["competitors"] = [];
  try {
    const endpoint = new URL("https://html.duckduckgo.com/html/");
    endpoint.searchParams.set("q", query);
    const response = await fetch(endpoint, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SEO-Agent/1.0)" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const $ = load((await response.text()).slice(0, 1_000_000));
    const urls = [...new Set($(".result__a").toArray()
      .map((element) => resultUrl($(element).attr("href") ?? ""))
      .filter(Boolean))].slice(0, 3);
    await Promise.all(urls.map(async (url) => {
      try {
        const headings = await competitorHeadings(url, timeoutMs);
        if (headings.length) competitors.push({ url, headings });
      } catch (error) {
        let host = url;
        try {
          host = new URL(url).hostname;
        } catch {
          // keep raw url fallback
        }
        const detail = error instanceof Error && error.message.startsWith("HTTP ") ? error.message : "request timed out or failed";
        warnings.push(`Competitor research for ${host} was skipped (${detail}).`);
      }
    }));
  } catch (error) {
    const detail = error instanceof Error && error.message.startsWith("HTTP ") ? error.message : "request timed out or failed";
    warnings.push(`Competitor heading research was unavailable (${detail}).`);
  }

  return {
    query,
    title: query,
    title_terms: titleTerms,
    title_trigger_queries: titleTriggerQueries,
    suggestions: uniqueSuggestions,
    competitors,
    warnings,
  };
}

export function sitemapSuggestions(analysis: { primary_keywords?: string[]; secondary_keywords?: string[] }, urls: string[], limit = 5): string[] {
  const keywords = [...(analysis.primary_keywords ?? []), ...(analysis.secondary_keywords ?? [])];
  return urls
    .map((url) => {
      const pathWords = new Set(new URL(url).pathname.toLowerCase().match(/[a-z0-9]+/g) ?? []);
      const keyword = keywords.find((candidate) =>
        (candidate.toLowerCase().match(/[a-z0-9]+/g) ?? []).some((word) => pathWords.has(word)));
      return { url, keyword };
    })
    .sort((left, right) => Number(Boolean(right.keyword)) - Number(Boolean(left.keyword)))
    .slice(0, limit)
    .map(({ url, keyword }) => keyword ? `${url} - relevant to ${keyword}` : url);
}

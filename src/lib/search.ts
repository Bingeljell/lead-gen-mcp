import type { SearchResult } from "./leadScoring.js";

// ── SearXNG ──────────────────────────────────────────────────────────────────

interface SearxItem { title?: string; url?: string; content?: string; }
interface SearxResponse { results?: SearxItem[]; }

async function searxng(baseUrl: string, query: string, max: number): Promise<SearchResult[]> {
  const url = new URL("/search", baseUrl);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");

  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`SearXNG ${res.status}`);

  const body = (await res.json()) as SearxResponse;
  return (body.results ?? [])
    .slice(0, max)
    .map((item, i) => ({
      url: item.url?.trim() ?? "",
      title: item.title?.trim() || item.url?.trim() || "",
      snippet: item.content?.trim() || "",
      rank: i + 1,
    }))
    .filter((r) => r.url);
}

// ── Brave ─────────────────────────────────────────────────────────────────────

interface BraveWebResult { title?: string; url?: string; description?: string; }
interface BraveResponse { web?: { results?: BraveWebResult[] } }

async function brave(apiKey: string, query: string, max: number): Promise<SearchResult[]> {
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(max));

  const res = await fetch(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`Brave ${res.status}`);

  const body = (await res.json()) as BraveResponse;
  return (body.web?.results ?? [])
    .slice(0, max)
    .map((item, i) => ({
      url: item.url?.trim() ?? "",
      title: item.title?.trim() || item.url?.trim() || "",
      snippet: item.description?.trim() || "",
      rank: i + 1,
    }))
    .filter((r) => r.url);
}

// ── DuckDuckGo (no-key fallback) ──────────────────────────────────────────────
// Uses the lite HTML endpoint — no API key required.
// Quality is lower than SearXNG/Brave; good for trying the tool, not production.

async function duckduckgo(query: string, max: number): Promise<SearchResult[]> {
  const res = await fetch("https://lite.duckduckgo.com/lite/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "Mozilla/5.0 (compatible; LeadGenMCP/0.1)",
    },
    body: new URLSearchParams({ q: query }).toString(),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) throw new Error(`DDG ${res.status}`);
  const html = await res.text();

  const results: SearchResult[] = [];

  // DDG lite uses single-quoted attributes: href="..." class='result-link'
  // href appears before class in the tag — pattern handles both quote styles and any attribute order
  const titleRe = /<a\b[^>]+\bhref=(["'])(https?:\/\/[^"']+)\1[^>]+class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<td\b[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/g;

  const titles = [...html.matchAll(titleRe)];
  const snippets = [...html.matchAll(snippetRe)];

  for (let i = 0; i < Math.min(titles.length, max); i++) {
    const url = titles[i][2].trim();
    const title = titles[i][3].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const snippet = (snippets[i]?.[1] ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (url && !url.includes("duckduckgo.com")) results.push({ url, title: title || url, snippet, rank: results.length + 1 });
  }

  return results;
}

// ── Public facade ─────────────────────────────────────────────────────────────

export async function search(query: string, maxResults: number): Promise<SearchResult[]> {
  const searxngUrl = process.env.SEARXNG_BASE_URL;
  const braveKey = process.env.BRAVE_SEARCH_API_KEY;

  if (searxngUrl) {
    try {
      return await searxng(searxngUrl, query, maxResults);
    } catch (e) {
      console.error(`[lead-gen-mcp] SearXNG failed (${(e as Error).message}), falling back to DuckDuckGo.`);
    }
  }

  if (braveKey) {
    try {
      return await brave(braveKey, query, maxResults);
    } catch (e) {
      console.error(`[lead-gen-mcp] Brave failed (${(e as Error).message}), falling back to DuckDuckGo.`);
    }
  }

  if (!searxngUrl && !braveKey) {
    console.error("[lead-gen-mcp] No SEARXNG_BASE_URL or BRAVE_SEARCH_API_KEY set. Falling back to DuckDuckGo (reduced quality).");
  }
  return duckduckgo(query, maxResults);
}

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

// ── Public facade ─────────────────────────────────────────────────────────────

export async function search(query: string, maxResults: number): Promise<SearchResult[]> {
  const searxngUrl = process.env.SEARXNG_BASE_URL;
  const braveKey = process.env.BRAVE_SEARCH_API_KEY;

  if (searxngUrl) {
    return searxng(searxngUrl, query, maxResults);
  }
  if (braveKey) {
    return brave(braveKey, query, maxResults);
  }
  throw new Error(
    "No search provider configured. Set SEARXNG_BASE_URL or BRAVE_SEARCH_API_KEY in your environment."
  );
}

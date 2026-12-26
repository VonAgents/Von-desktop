import type { SearchProviderKind } from "@von/contracts";
import { safeFetch, type SafeFetchOptions } from "./safeFetch.ts";

export interface RawSearchResult {
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
  readonly publishedDate?: string;
}

export interface SearchBackendParams {
  readonly provider: SearchProviderKind;
  readonly query: string;
  readonly apiKey: string | null;
  readonly endpoint: string | null;
  readonly maxResults?: number;
  readonly maxCharacters?: number;
  readonly signal?: AbortSignal;
  readonly safeFetchOptions?: SafeFetchOptions;
}

/**
 * Unified SSRF-safe search backend supporting `nine_router` (/v1/search),
 * `tavily`, `brave`, `exa`, and `searxng`.
 */
export async function searchWebBackend(
  params: SearchBackendParams,
): Promise<ReadonlyArray<RawSearchResult>> {
  const maxResults = params.maxResults ?? 12;
  const maxCharacters = params.maxCharacters ?? 4000;
  const fetchOpts: SafeFetchOptions = {
    timeoutMs: 15_000,
    maxBytes: 4 * 1024 * 1024,
    minDomainIntervalMs: 50,
    ...(params.signal ? { signal: params.signal } : {}),
    ...params.safeFetchOptions,
  };

  if (params.provider === "nine_router") {
    const base = params.endpoint?.trim();
    if (!base) {
      throw new Error("9Router endpoint is not configured.");
    }
    const url = new URL("/v1/search", base).toString();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (params.apiKey) headers.Authorization = `Bearer ${params.apiKey}`;
    const res = await safeFetch(url, {
      ...fetchOpts,
      method: "POST",
      headers,
      body: JSON.stringify({
        query: params.query,
        max_results: maxResults,
        max_characters: maxCharacters,
      }),
    });
    if (!res.ok) throw new Error(`9Router search failed (${res.status}).`);
    const data = JSON.parse(new TextDecoder().decode(res.body)) as {
      results?: Array<{
        title?: string;
        url?: string;
        snippet?: string;
        content?: string;
        published_date?: string;
        publishedDate?: string;
      }>;
    };
    return (data.results ?? []).slice(0, maxResults).map((r) => ({
      title: r.title ?? r.url ?? "Untitled",
      url: r.url ?? "",
      snippet: (r.content ?? r.snippet ?? "").slice(0, maxCharacters),
      ...((r.published_date ?? r.publishedDate)
        ? { publishedDate: r.published_date ?? r.publishedDate }
        : {}),
    }));
  }

  if (params.provider === "tavily") {
    if (!params.apiKey) throw new Error("Tavily API key is missing.");
    const res = await safeFetch("https://api.tavily.com/search", {
      ...fetchOpts,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: params.apiKey,
        query: params.query,
        max_results: maxResults,
        include_raw_content: true,
        search_depth: "advanced",
      }),
    });
    if (!res.ok) throw new Error(`Tavily search failed (${res.status}).`);
    const data = JSON.parse(new TextDecoder().decode(res.body)) as {
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
        raw_content?: string;
        published_date?: string;
      }>;
    };
    return (data.results ?? []).slice(0, maxResults).map((r) => ({
      title: r.title ?? r.url ?? "Untitled",
      url: r.url ?? "",
      snippet: (r.raw_content ?? r.content ?? "").slice(0, maxCharacters),
      ...(r.published_date ? { publishedDate: r.published_date } : {}),
    }));
  }

  if (params.provider === "brave") {
    if (!params.apiKey) throw new Error("Brave API key is missing.");
    const url = new URL("https://api.search.brave.com/res/v1/web/search");
    url.searchParams.set("q", params.query);
    url.searchParams.set("count", String(Math.min(maxResults, 20)));
    const res = await safeFetch(url.toString(), {
      ...fetchOpts,
      headers: {
        Accept: "application/json",
        "X-Subscription-Token": params.apiKey,
      },
    });
    if (!res.ok) throw new Error(`Brave search failed (${res.status}).`);
    const data = JSON.parse(new TextDecoder().decode(res.body)) as {
      web?: {
        results?: Array<{
          title?: string;
          url?: string;
          description?: string;
          age?: string;
          page_age?: string;
        }>;
      };
    };
    return (data.web?.results ?? []).slice(0, maxResults).map((r) => ({
      title: r.title ?? r.url ?? "Untitled",
      url: r.url ?? "",
      snippet: (r.description ?? "").slice(0, maxCharacters),
      ...((r.page_age ?? r.age) ? { publishedDate: r.page_age ?? r.age } : {}),
    }));
  }

  if (params.provider === "exa") {
    if (!params.apiKey) throw new Error("Exa API key is missing.");
    const res = await safeFetch("https://api.exa.ai/search", {
      ...fetchOpts,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": params.apiKey,
      },
      body: JSON.stringify({
        query: params.query,
        numResults: maxResults,
        contents: { text: { maxCharacters: Math.max(maxCharacters, 6000) } },
      }),
    });
    if (!res.ok) throw new Error(`Exa search failed (${res.status}).`);
    const data = JSON.parse(new TextDecoder().decode(res.body)) as {
      results?: Array<{
        title?: string;
        url?: string;
        text?: string;
        publishedDate?: string;
      }>;
    };
    return (data.results ?? []).slice(0, maxResults).map((r) => ({
      title: r.title ?? r.url ?? "Untitled",
      url: r.url ?? "",
      snippet: (r.text ?? "").slice(0, maxCharacters),
      ...(r.publishedDate ? { publishedDate: r.publishedDate } : {}),
    }));
  }

  if (params.provider === "searxng") {
    const base = params.endpoint?.trim();
    if (!base) throw new Error("SearXNG endpoint URL is missing.");
    const url = new URL("/search", base);
    url.searchParams.set("q", params.query);
    url.searchParams.set("format", "json");
    const res = await safeFetch(url.toString(), {
      ...fetchOpts,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`SearXNG search failed (${res.status}).`);
    const data = JSON.parse(new TextDecoder().decode(res.body)) as {
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
        publishedDate?: string;
      }>;
    };
    return (data.results ?? []).slice(0, maxResults).map((r) => ({
      title: r.title ?? r.url ?? "Untitled",
      url: r.url ?? "",
      snippet: (r.content ?? "").slice(0, maxCharacters),
      ...(r.publishedDate ? { publishedDate: r.publishedDate } : {}),
    }));
  }

  return [];
}

/**
 * Optional 9Router `/v1/web/fetch` proxy helper when `nativeAiLoopEnabled` is on.
 */
export async function fetchViaNineRouter(params: {
  readonly endpoint: string;
  readonly apiKey: string | null;
  readonly url: string;
  readonly signal?: AbortSignal;
  readonly safeFetchOptions?: SafeFetchOptions;
}): Promise<{
  readonly text: string;
  readonly title?: string;
  readonly contentType?: string;
} | null> {
  try {
    const fetchUrl = new URL("/v1/web/fetch", params.endpoint).toString();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (params.apiKey) headers.Authorization = `Bearer ${params.apiKey}`;
    const res = await safeFetch(fetchUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ url: params.url }),
      timeoutMs: 12_000,
      maxBytes: 5 * 1024 * 1024,
      ...(params.signal ? { signal: params.signal } : {}),
      ...params.safeFetchOptions,
    });
    if (!res.ok) return null;
    const data = JSON.parse(new TextDecoder().decode(res.body)) as {
      text?: string;
      content?: string;
      title?: string;
      content_type?: string;
    };
    const text = data.text ?? data.content ?? "";
    if (!text) return null;
    return {
      text,
      ...(data.title ? { title: data.title } : {}),
      ...(data.content_type ? { contentType: data.content_type } : {}),
    };
  } catch {
    return null;
  }
}

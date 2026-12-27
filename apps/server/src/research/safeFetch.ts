// @effect-diagnostics nodeBuiltinImport:off extendsNativeError:off globalDate:off globalTimers:off globalRandom:off -- Plain async SSRF-safe HTTP fetcher outside Effect runtime.
import * as NodeDnsPromises from "node:dns/promises";
import * as NodeNet from "node:net";

/**
 * SSRF-safe HTTP fetcher for Deep Web Research.
 * Allows http/https only, blocks private/loopback/link-local/IPv6-mapped IPs,
 * re-validates DNS and every redirect hop, and enforces byte/time/retry caps.
 */

export type SafeContentKind = "html" | "pdf" | "text" | "unknown";

export interface SafeFetchOptions {
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly maxRedirects?: number;
  readonly maxRetries?: number;
  readonly minDomainIntervalMs?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly method?: "GET" | "HEAD" | "POST";
  readonly body?: string;
  readonly signal?: AbortSignal;
  /**
   * Test-only escape hatch: allow loopback/private IPs for local deterministic mock HTTP servers.
   * Production callers MUST leave this false/undefined.
   */
  readonly allowPrivateNetworkForTests?: boolean;
  /** Optional custom fetch implementation (for unit tests). */
  readonly fetchImpl?: typeof fetch;
  /** Optional custom DNS lookup (for unit tests). */
  readonly lookupImpl?: (
    hostname: string,
  ) => Promise<ReadonlyArray<{ address: string; family: number }>>;
}

export interface SafeFetchResult {
  readonly url: string;
  readonly finalUrl: string;
  readonly status: number;
  readonly ok: boolean;
  readonly contentType: string;
  readonly contentKind: SafeContentKind;
  readonly body: Uint8Array;
  readonly redirectChain: ReadonlyArray<string>;
}

export class SafeFetchError extends Error {
  readonly code:
    | "blocked_protocol"
    | "blocked_host"
    | "invalid_url"
    | "too_many_redirects"
    | "response_too_large"
    | "timeout"
    | "aborted"
    | "network_error";

  constructor(code: SafeFetchError["code"], message: string) {
    super(message);
    this.name = "SafeFetchError";
    this.code = code;
  }
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_MIN_DOMAIN_INTERVAL_MS = 150;
const DEFAULT_USER_AGENT =
  "VonDesktop-Research/1.0 (+https://github.com/ianimatethings12-stack/deck-code)";

const domainLastFetch = new Map<string, number>();

function parseIpv4(ip: string): readonly [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

export function isBlockedIpv4(ip: string): boolean {
  const octets = parseIpv4(ip);
  if (!octets) return true;
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function expandIpv6(raw: string): string | null {
  let ip = raw.toLowerCase().split("%")[0] ?? "";
  // Handle IPv4-mapped tail like ::ffff:127.0.0.1
  const lastColon = ip.lastIndexOf(":");
  if (lastColon >= 0 && ip.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4(ip.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    ip = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  if (halves.length === 1 && left.length !== 8) return null;
  const groups = [
    ...left,
    ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => "0"),
    ...right,
  ];
  if (groups.length !== 8) return null;
  return groups.map((g) => g.padStart(4, "0")).join(":");
}

export function isBlockedIpv6(ip: string): boolean {
  const expanded = expandIpv6(ip);
  if (!expanded) return true;
  const groups = expanded.split(":").map((g) => Number.parseInt(g, 16));
  if (groups.some((n) => Number.isNaN(n))) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  // :: unspecified or ::1 loopback
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 <= 1) {
    return true;
  }
  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96 or ::ffff:0:0:0/96
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    ((g4 === 0 && g5 === 0xffff) || (g4 === 0 && g5 === 0) || (g4 === 0xffff && g5 === 0))
  ) {
    const a = (g6 >> 8) & 0xff;
    const b = g6 & 0xff;
    const c = (g7 >> 8) & 0xff;
    const d = g7 & 0xff;
    return isBlockedIpv4(`${a}.${b}.${c}.${d}`);
  }
  // NAT64 well-known prefix 64:ff9b::/96
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    const a = (g6 >> 8) & 0xff;
    const b = g6 & 0xff;
    const c = (g7 >> 8) & 0xff;
    const d = g7 & 0xff;
    return isBlockedIpv4(`${a}.${b}.${c}.${d}`);
  }
  // fc00::/7 unique local addresses
  if ((g0 & 0xfe00) === 0xfc00) return true;
  // fe80::/10 link-local
  if ((g0 & 0xffc0) === 0xfe80) return true;
  // ff00::/8 multicast
  if ((g0 & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 documentation
  if (g0 === 0x2001 && g1 === 0x0db8) return true;
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const family = NodeNet.isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  return true;
}

function isBlockedHostnameLiteral(hostname: string): boolean {
  const normalized = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal") ||
    normalized === "metadata.google.internal"
  ) {
    return true;
  }
  const family = NodeNet.isIP(normalized);
  if (family !== 0) {
    return isBlockedIpAddress(normalized);
  }
  return false;
}

export async function validateSafeUrl(
  rawUrl: string,
  options?: Pick<SafeFetchOptions, "allowPrivateNetworkForTests" | "lookupImpl">,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SafeFetchError("invalid_url", `Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SafeFetchError("blocked_protocol", `Blocked protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new SafeFetchError("blocked_host", "URLs with embedded credentials are blocked.");
  }
  if (options?.allowPrivateNetworkForTests) {
    return parsed;
  }
  const rawHost = parsed.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedHostnameLiteral(rawHost)) {
    throw new SafeFetchError("blocked_host", `Blocked private or local host: ${rawHost}`);
  }
  const lookup =
    options?.lookupImpl ??
    ((host: string) => NodeDnsPromises.lookup(host, { all: true, verbatim: true }));
  let addresses: ReadonlyArray<{ address: string; family: number }>;
  try {
    addresses = await lookup(rawHost);
  } catch (err) {
    throw new SafeFetchError(
      "network_error",
      `DNS lookup failed for ${rawHost}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (addresses.length === 0) {
    throw new SafeFetchError("network_error", `No DNS records found for ${rawHost}`);
  }
  for (const record of addresses) {
    if (isBlockedIpAddress(record.address)) {
      throw new SafeFetchError(
        "blocked_host",
        `Host ${rawHost} resolved to blocked address ${record.address}`,
      );
    }
  }
  return parsed;
}

export function sniffContentKind(
  contentType: string,
  body: Uint8Array,
  url: string,
): SafeContentKind {
  const ct = contentType.toLowerCase();
  if (ct.includes("application/pdf")) return "pdf";
  if (
    body.length >= 4 &&
    body[0] === 0x25 &&
    body[1] === 0x50 &&
    body[2] === 0x44 &&
    body[3] === 0x46
  ) {
    return "pdf";
  }
  if (ct.includes("text/html") || ct.includes("application/xhtml+xml")) return "html";
  if (
    ct.includes("text/plain") ||
    ct.includes("text/markdown") ||
    ct.includes("application/json") ||
    ct.includes("text/csv") ||
    ct.includes("application/xml") ||
    ct.includes("text/xml")
  ) {
    return "text";
  }
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith(".pdf")) return "pdf";
    if (pathname.endsWith(".md") || pathname.endsWith(".txt")) return "text";
    if (pathname.endsWith(".html") || pathname.endsWith(".htm")) return "html";
  } catch {
    // ignore
  }
  const head = new TextDecoder("utf-8", { fatal: false }).decode(body.subarray(0, 512)).trimStart();
  if (/^<!doctype\s+html/i.test(head) || /^<html[\s>]/i.test(head)) return "html";
  return "unknown";
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1_000, 30_000);
  }
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    const diff = dateMs - Date.now();
    return diff > 0 ? Math.min(diff, 30_000) : 0;
  }
  return null;
}

async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  if (signal?.aborted) {
    throw new SafeFetchError("aborted", "Request aborted.");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new SafeFetchError("aborted", "Request aborted."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function throttleDomain(
  hostname: string,
  minIntervalMs: number,
  signal?: AbortSignal,
): Promise<void> {
  if (minIntervalMs <= 0) return;
  const last = domainLastFetch.get(hostname) ?? 0;
  const wait = last + minIntervalMs - Date.now();
  if (wait > 0) {
    await sleepWithSignal(wait, signal);
  }
  domainLastFetch.set(hostname, Date.now());
}

async function readBodyCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new SafeFetchError(
      "response_too_large",
      `Response content-length (${declared} bytes) exceeds limit (${maxBytes} bytes).`,
    );
  }
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new SafeFetchError(
        "response_too_large",
        `Response size (${buf.byteLength} bytes) exceeds limit (${maxBytes} bytes).`,
      );
    }
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new SafeFetchError(
          "response_too_large",
          `Response exceeded max size of ${maxBytes} bytes.`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const minDomainIntervalMs = options.allowPrivateNetworkForTests
    ? (options.minDomainIntervalMs ?? 0)
    : (options.minDomainIntervalMs ?? DEFAULT_MIN_DOMAIN_INTERVAL_MS);
  const fetchImpl = options.fetchImpl ?? fetch;

  let currentUrl = rawUrl;
  const redirectChain: string[] = [];

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const parsed = await validateSafeUrl(currentUrl, options);
    await throttleDomain(parsed.hostname.toLowerCase(), minDomainIntervalMs, options.signal);

    let response: Response | undefined;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (options.signal?.aborted) {
        throw new SafeFetchError("aborted", "Request aborted.");
      }
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const onExternalAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onExternalAbort, { once: true });

      try {
        response = await fetchImpl(parsed.toString(), {
          method: hop === 0 ? (options.method ?? "GET") : "GET",
          headers: {
            "User-Agent": DEFAULT_USER_AGENT,
            Accept:
              "text/html,application/xhtml+xml,application/pdf,text/plain,text/markdown;q=0.9,*/*;q=0.5",
            ...options.headers,
          },
          ...(hop === 0 && options.body !== undefined ? { body: options.body } : {}),
          redirect: "manual",
          signal: controller.signal,
        });
      } catch (err) {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onExternalAbort);
        if (options.signal?.aborted) {
          throw new SafeFetchError("aborted", "Request aborted.");
        }
        if (timedOut) {
          if (attempt < maxRetries) {
            await sleepWithSignal(350 * 2 ** attempt + Math.random() * 200, options.signal);
            continue;
          }
          throw new SafeFetchError(
            "timeout",
            `Request timed out after ${timeoutMs}ms: ${currentUrl}`,
          );
        }
        if (attempt < maxRetries) {
          await sleepWithSignal(350 * 2 ** attempt + Math.random() * 200, options.signal);
          continue;
        }
        throw new SafeFetchError(
          "network_error",
          `Fetch failed for ${currentUrl}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onExternalAbort);
      }

      if ((response.status === 429 || response.status === 503) && attempt < maxRetries) {
        const retryAfter = parseRetryAfterMs(response.headers.get("retry-after"));
        await response.body?.cancel().catch(() => undefined);
        const backoffMs = retryAfter ?? 500 * 2 ** attempt + Math.random() * 300;
        await sleepWithSignal(backoffMs, options.signal);
        continue;
      }
      break;
    }

    if (!response) {
      throw new SafeFetchError("network_error", `No response received for ${currentUrl}`);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (!location) {
        return {
          url: rawUrl,
          finalUrl: currentUrl,
          status: response.status,
          ok: false,
          contentType: response.headers.get("content-type") ?? "",
          contentKind: "unknown",
          body: new Uint8Array(0),
          redirectChain,
        };
      }
      if (hop === maxRedirects) {
        throw new SafeFetchError(
          "too_many_redirects",
          `Exceeded max redirects (${maxRedirects}) from ${rawUrl}`,
        );
      }
      const nextUrl = new URL(location, parsed).toString();
      redirectChain.push(nextUrl);
      currentUrl = nextUrl;
      continue;
    }

    const body = await readBodyCapped(response, maxBytes);
    const contentType = response.headers.get("content-type") ?? "";
    const contentKind = sniffContentKind(contentType, body, currentUrl);
    return {
      url: rawUrl,
      finalUrl: currentUrl,
      status: response.status,
      ok: response.ok,
      contentType,
      contentKind,
      body,
      redirectChain,
    };
  }

  throw new SafeFetchError("too_many_redirects", `Exceeded max redirects for ${rawUrl}`);
}

export async function withRetryBackoff<T>(
  fn: () => Promise<T>,
  options: {
    readonly maxRetries?: number;
    readonly baseDelayMs?: number;
    readonly signal?: AbortSignal;
    readonly shouldRetry?: (error: unknown) => boolean;
  } = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (options.signal?.aborted) {
      throw new SafeFetchError("aborted", "Operation aborted.");
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const retryable =
        options.shouldRetry?.(err) ??
        /\b(429|503|rate.?limit|timeout|ECONNRESET|ETIMEDOUT)\b/i.test(
          err instanceof Error ? err.message : String(err),
        );
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 250);
      await sleepWithSignal(delayMs, options.signal);
    }
  }
  throw lastError;
}

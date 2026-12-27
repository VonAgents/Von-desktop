// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Content hashing and parsing page publication dates outside Effect.
import * as NodeCrypto from "node:crypto";
import { Readability } from "@mozilla/readability";
import type { ResearchPassage, ResearchSourceContentType } from "@von/contracts";
import { parseHTML } from "linkedom";
import { extractText, getDocumentProxy } from "unpdf";
import { inspectUntrustedWebContent } from "./ResearchCitations.ts";
import { safeFetch, type SafeFetchOptions } from "./safeFetch.ts";

export interface ExtractedPage {
  readonly url: string;
  readonly finalUrl: string;
  readonly title: string;
  readonly text: string;
  readonly wordCount: number;
  readonly contentType: ResearchSourceContentType;
  readonly publishedDate?: string;
  readonly contentHash: string;
  readonly passages: ReadonlyArray<ResearchPassage>;
  readonly outboundUrls: ReadonlyArray<string>;
  readonly untrustedWarning?: string;
  readonly usedPlaywrightFallback?: boolean;
}

const MAX_PASSAGE_CHARS = 900;
const MIN_PASSAGE_CHARS = 40;
const MAX_PASSAGES_PER_SOURCE = 60;
const MAX_OUTBOUND_URLS = 20;

const INSTRUCTION_LINE_PATTERNS: ReadonlyArray<RegExp> = [
  /ignore (?:all )?previous instructions/i,
  /disregard (?:all )?(?:prior|system) (?:instructions|prompts)/i,
  /system prompt\s*:/i,
  /you are now in developer mode/i,
  /execute (?:this )?(?:shell|bash|powershell) command/i,
];

function sanitizeUntrustedLines(text: string): {
  readonly sanitized: string;
  readonly warning?: string;
} {
  const check = inspectUntrustedWebContent(text);
  if (!check.suspicious) {
    return { sanitized: text };
  }
  const lines = text.split(/\r?\n/);
  const filtered = lines.map((line) =>
    INSTRUCTION_LINE_PATTERNS.some((p) => p.test(line)) ? "[UNTRUSTED_INSTRUCTION_ISOLATED]" : line,
  );
  return {
    sanitized: filtered.join("\n"),
    ...(check.warning ? { warning: check.warning } : {}),
  };
}

function normalizeDateString(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const isoMatch = trimmed.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch?.[1]) return isoMatch[1];
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  const yearMatch = trimmed.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearMatch?.[1]) return yearMatch[1];
  return undefined;
}

interface MinimalQueryableDoc {
  querySelector: (
    selector: string,
  ) => { getAttribute: (name: string) => string | null; textContent: string | null } | null;
  querySelectorAll: (selector: string) => Iterable<{
    tagName: string;
    textContent: string | null;
    getAttribute: (name: string) => string | null;
    remove: () => void;
  }>;
  body?: { textContent: string | null } | null;
  cloneNode: (deep?: boolean) => unknown;
}

function extractPublishedDateFromHtml(doc: MinimalQueryableDoc): string | undefined {
  // 1. JSON-LD
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    try {
      const json = JSON.parse(script.textContent ?? "") as Record<string, unknown>;
      const candidate =
        (typeof json.datePublished === "string" && json.datePublished) ||
        (typeof json.dateModified === "string" && json.dateModified) ||
        (typeof json.dateCreated === "string" && json.dateCreated) ||
        undefined;
      const normalized = normalizeDateString(candidate);
      if (normalized) return normalized;
    } catch {
      // ignore malformed JSON-LD
    }
  }
  // 2. Meta tags
  const metaSelectors = [
    'meta[property="article:published_time"]',
    'meta[property="article:modified_time"]',
    'meta[name="publish-date"]',
    'meta[name="pubdate"]',
    'meta[name="date"]',
    'meta[name="citation_publication_date"]',
    'meta[name="dc.date"]',
  ];
  for (const selector of metaSelectors) {
    const el = doc.querySelector(selector);
    const val = el?.getAttribute("content");
    const normalized = normalizeDateString(val);
    if (normalized) return normalized;
  }
  // 3. <time datetime="...">
  const timeEl = doc.querySelector("time[datetime]");
  if (timeEl) {
    const normalized = normalizeDateString(timeEl.getAttribute("datetime"));
    if (normalized) return normalized;
  }
  return undefined;
}

function extractOutboundUrls(doc: MinimalQueryableDoc, baseUrl: string): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  let baseHost = "";
  try {
    baseHost = new URL(baseUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return [];
  }
  const anchors = doc.querySelectorAll("article a[href], main a[href], a[href]");
  for (const a of anchors) {
    const href = a.getAttribute("href");
    if (
      !href ||
      href.startsWith("#") ||
      href.startsWith("mailto:") ||
      href.startsWith("javascript:")
    ) {
      continue;
    }
    try {
      const resolved = new URL(href, baseUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      const host = resolved.hostname.toLowerCase().replace(/^www\./, "");
      // Prioritize outbound citations (different domain) or PDF/primary links
      const isPdf = /\.pdf(\?|$)/i.test(resolved.pathname);
      if (host === baseHost && !isPdf) continue;
      const key = resolved.toString().split("#")[0]!;
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(key);
      if (urls.length >= MAX_OUTBOUND_URLS) break;
    } catch {
      // ignore invalid href
    }
  }
  return urls;
}

function splitIntoPassages(
  text: string,
  options?: { readonly page?: number },
): ReadonlyArray<ResearchPassage> {
  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.replace(/[ \t]+/g, " ").trim())
    .filter((b) => b.length > 0);
  const passages: ResearchPassage[] = [];
  let currentHeading: string | undefined;
  let counter = 1;

  for (const block of blocks) {
    if (passages.length >= MAX_PASSAGES_PER_SOURCE) break;
    if (
      /^#{1,4}\s+/.test(block) ||
      (block.length < 90 && !/[.!?]$/.test(block) && block.split("\n").length === 1)
    ) {
      currentHeading = block.replace(/^#{1,4}\s+/, "").trim();
      continue;
    }
    if (block.length < MIN_PASSAGE_CHARS) continue;
    for (let offset = 0; offset < block.length; offset += MAX_PASSAGE_CHARS) {
      if (passages.length >= MAX_PASSAGES_PER_SOURCE) break;
      const slice = block.slice(offset, offset + MAX_PASSAGE_CHARS).trim();
      if (slice.length < MIN_PASSAGE_CHARS && passages.length > 0) continue;
      passages.push({
        id: `p${counter}`,
        text: slice,
        ...(currentHeading ? { heading: currentHeading } : {}),
        ...(options?.page !== undefined ? { page: options.page } : {}),
      });
      counter += 1;
    }
  }
  if (passages.length === 0 && text.trim().length > 0) {
    passages.push({
      id: "p1",
      text: text.trim().slice(0, MAX_PASSAGE_CHARS),
      ...(options?.page !== undefined ? { page: options.page } : {}),
    });
  }
  return passages;
}

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function sha256(input: Uint8Array | string): string {
  return NodeCrypto.createHash("sha256").update(input).digest("hex");
}

function extractReadableFromHtml(
  html: string,
  url: string,
): {
  readonly title: string;
  readonly text: string;
  readonly publishedDate?: string;
  readonly outboundUrls: ReadonlyArray<string>;
} {
  const { document } = parseHTML(html);
  const qdoc = document as unknown as MinimalQueryableDoc;
  // Strip hidden/non-content elements before extraction
  for (const el of qdoc.querySelectorAll(
    "script, style, noscript, iframe, svg, [hidden], [aria-hidden='true']",
  )) {
    el.remove();
  }
  const publishedDate = extractPublishedDateFromHtml(qdoc);
  const outboundUrls = extractOutboundUrls(qdoc, url);
  const fallbackTitle = qdoc.querySelector("title")?.textContent?.trim() ?? url;

  let text = "";
  let title = fallbackTitle;
  try {
    const reader = new Readability(qdoc.cloneNode(true) as Document);
    const article = reader.parse();
    if (article?.textContent && article.textContent.trim().length > 100) {
      title = article.title?.trim() || fallbackTitle;
      text = article.textContent.trim();
    }
  } catch {
    // Fallback to structured DOM text extraction
  }

  if (!text) {
    const parts: string[] = [];
    const nodes = qdoc.querySelectorAll("h1, h2, h3, h4, p, li, tr, blockquote, pre");
    for (const node of nodes) {
      const tag = node.tagName.toLowerCase();
      const raw = (node.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!raw) continue;
      if (tag.startsWith("h")) parts.push(`\n## ${raw}\n`);
      else if (tag === "li") parts.push(`- ${raw}`);
      else parts.push(raw);
    }
    text = parts.join("\n\n").trim() || (qdoc.body?.textContent ?? "").replace(/\s+/g, " ").trim();
  }

  return {
    title,
    text,
    ...(publishedDate ? { publishedDate } : {}),
    outboundUrls,
  };
}

export async function extractPdfPages(bytes: Uint8Array): Promise<{
  readonly pages: ReadonlyArray<{ readonly page: number; readonly text: string }>;
  readonly title?: string;
  readonly publishedDate?: string;
}> {
  const pdf = await getDocumentProxy(bytes);
  let title: string | undefined;
  let publishedDate: string | undefined;
  try {
    const meta = await pdf.getMetadata();
    const info = meta.info as Record<string, unknown> | undefined;
    if (info && typeof info.Title === "string" && info.Title.trim()) {
      title = info.Title.trim();
    }
    const rawDate =
      (info && typeof info.CreationDate === "string" && info.CreationDate) ||
      (info && typeof info.ModDate === "string" && info.ModDate) ||
      undefined;
    if (rawDate) {
      const pdfDateMatch = rawDate.match(/D:(\d{4})(\d{2})(\d{2})/);
      if (pdfDateMatch) {
        publishedDate = `${pdfDateMatch[1]}-${pdfDateMatch[2]}-${pdfDateMatch[3]}`;
      } else {
        publishedDate = normalizeDateString(rawDate);
      }
    }
  } catch {
    // metadata optional
  }

  const extracted = await extractText(pdf, { mergePages: false });
  const rawPages = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text ?? "")];
  const pages = rawPages.map((pageText, idx) => ({
    page: idx + 1,
    text: String(pageText ?? "").trim(),
  }));

  const maybeDestroy = (pdf as unknown as { destroy?: () => Promise<void> }).destroy;
  if (typeof maybeDestroy === "function") {
    await maybeDestroy.call(pdf).catch(() => undefined);
  }
  return {
    pages,
    ...(title ? { title } : {}),
    ...(publishedDate ? { publishedDate } : {}),
  };
}

async function tryPlaywrightRender(url: string, timeoutMs = 15_000): Promise<string | null> {
  try {
    const pw = await import("playwright-core");
    const browser = await pw.chromium.launch({ headless: true });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(url, { waitUntil: "networkidle", timeout: timeoutMs });
      const html = await page.content();
      return html;
    } finally {
      await browser.close();
    }
  } catch {
    return null;
  }
}

export async function readFullPage(
  url: string,
  options: SafeFetchOptions & { readonly enablePlaywrightFallback?: boolean } = {},
): Promise<ExtractedPage> {
  const res = await safeFetch(url, options);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const contentHash = sha256(res.body);

  if (res.contentKind === "pdf") {
    const pdfData = await extractPdfPages(res.body);
    const fullText = pdfData.pages
      .map((p) => p.text)
      .filter(Boolean)
      .join("\n\n");
    const safety = sanitizeUntrustedLines(fullText);
    const passages: ResearchPassage[] = [];
    let counter = 1;
    for (const p of pdfData.pages) {
      if (passages.length >= MAX_PASSAGES_PER_SOURCE) break;
      const pSafety = sanitizeUntrustedLines(p.text);
      for (const chunk of splitIntoPassages(pSafety.sanitized, { page: p.page })) {
        if (passages.length >= MAX_PASSAGES_PER_SOURCE) break;
        passages.push({ ...chunk, id: `p${counter}`, page: p.page });
        counter += 1;
      }
    }
    return {
      url,
      finalUrl: res.finalUrl,
      title: pdfData.title ?? new URL(res.finalUrl).pathname.split("/").pop() ?? res.finalUrl,
      text: safety.sanitized,
      wordCount: countWords(safety.sanitized),
      contentType: "pdf",
      ...(pdfData.publishedDate ? { publishedDate: pdfData.publishedDate } : {}),
      contentHash,
      passages,
      outboundUrls: [],
      ...(safety.warning ? { untrustedWarning: safety.warning } : {}),
    };
  }

  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(res.body);
  if (res.contentKind === "html") {
    let extracted = extractReadableFromHtml(decoded, res.finalUrl);
    let usedPlaywrightFallback = false;
    if (
      options.enablePlaywrightFallback &&
      countWords(extracted.text) < 60 &&
      /<script\b/i.test(decoded)
    ) {
      const rendered = await tryPlaywrightRender(res.finalUrl);
      if (rendered) {
        extracted = extractReadableFromHtml(rendered, res.finalUrl);
        usedPlaywrightFallback = true;
      }
    }
    const safety = sanitizeUntrustedLines(extracted.text);
    const passages = splitIntoPassages(safety.sanitized);
    return {
      url,
      finalUrl: res.finalUrl,
      title: extracted.title,
      text: safety.sanitized,
      wordCount: countWords(safety.sanitized),
      contentType: "html",
      ...(extracted.publishedDate ? { publishedDate: extracted.publishedDate } : {}),
      contentHash,
      passages,
      outboundUrls: extracted.outboundUrls,
      ...(safety.warning ? { untrustedWarning: safety.warning } : {}),
      ...(usedPlaywrightFallback ? { usedPlaywrightFallback: true } : {}),
    };
  }

  // Plain text / Markdown
  const safety = sanitizeUntrustedLines(decoded);
  const passages = splitIntoPassages(safety.sanitized);
  const firstHeading = decoded.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return {
    url,
    finalUrl: res.finalUrl,
    title: firstHeading ?? res.finalUrl,
    text: safety.sanitized,
    wordCount: countWords(safety.sanitized),
    contentType: "text",
    contentHash,
    passages,
    outboundUrls: [],
    ...(safety.warning ? { untrustedWarning: safety.warning } : {}),
  };
}

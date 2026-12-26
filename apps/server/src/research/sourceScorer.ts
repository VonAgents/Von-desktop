import type { ResearchSourceTier } from "@von/contracts";
import { extractDomain } from "./ResearchCitations.ts";

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "source",
  "s",
  "spm",
  "igshid",
]);

const OFFICIAL_OR_ACADEMIC_PATTERNS: ReadonlyArray<RegExp> = [
  /\.gov$/i,
  /\.gov\.[a-z]{2}$/i,
  /\.edu$/i,
  /\.ac\.[a-z]{2}$/i,
  /\.int$/i,
  /(^|\.)arxiv\.org$/i,
  /(^|\.)pubmed\.ncbi\.nlm\.nih\.gov$/i,
  /(^|\.)nature\.com$/i,
  /(^|\.)science\.org$/i,
  /(^|\.)ieee\.org$/i,
  /(^|\.)acm\.org$/i,
  /(^|\.)doi\.org$/i,
  /(^|\.)sec\.gov$/i,
  /(^|\.)ietf\.org$/i,
  /(^|\.)w3\.org$/i,
  /(^|\.)iso\.org$/i,
  /(^|\.)nist\.gov$/i,
  /(^|\.)who\.int$/i,
  /(^|\.)oecd\.org$/i,
  /(^|\.)worldbank\.org$/i,
];

const PRIMARY_DOC_PATTERNS: ReadonlyArray<RegExp> = [
  /(^|\.)github\.com$/i,
  /(^|\.)docs\./i,
  /(^|\.)developer\./i,
  /(^|\.)spec\./i,
  /(^|\.)rfc-editor\.org$/i,
  /(^|\.)mozilla\.org$/i,
  /(^|\.)nodejs\.org$/i,
  /(^|\.)python\.org$/i,
  /(^|\.)typescriptlang\.org$/i,
  /(^|\.)effect\.website$/i,
  /(^|\.)microsoft\.com$/i,
  /(^|\.)learn\.microsoft\.com$/i,
  /(^|\.)cloud\.google\.com$/i,
  /(^|\.)aws\.amazon\.com$/i,
  /(^|\.)openai\.com$/i,
  /(^|\.)anthropic\.com$/i,
];

const REPUTABLE_PRESS_DOMAINS = new Set([
  "reuters.com",
  "apnews.com",
  "bloomberg.com",
  "ft.com",
  "wsj.com",
  "economist.com",
  "nytimes.com",
  "washingtonpost.com",
  "bbc.com",
  "bbc.co.uk",
  "theguardian.com",
  "arstechnica.com",
  "theverge.com",
  "wired.com",
  "techcrunch.com",
  "theregister.com",
  "infoworld.com",
  "zdnet.com",
  "cnbc.com",
  "hbr.org",
  "technologyreview.com",
  "quantamagazine.org",
  "lwn.net",
  "infoq.com",
  "stackoverflow.blog",
]);

const SPAM_DOMAIN_PATTERNS: ReadonlyArray<RegExp> = [
  /(^|\.)pinterest\./i,
  /(^|\.)quora\.com$/i,
  /top\d+best/i,
  /best-?reviews?/i,
  /coupon|promo-?code|cheap-?deals/i,
  /scraped|contentfarm|listicle/i,
  /(^|\.)seo-?spam\./i,
  /(^|\.)spam-?farm\./i,
  /(^|\.)ai-?slop\./i,
  /(^|\.)clickbait\./i,
];

const SPAM_TITLE_PATTERNS: ReadonlyArray<RegExp> = [
  /top \d+ best .+ \d{4} \(updated/i,
  /\bbuy now\b.*\bdiscount\b/i,
  /\baffiliate\b.*\bcommission\b/i,
  /\b10x your\b.*\bguaranteed\b/i,
  /\byou won't believe\b/i,
  /\bclick here to unlock\b/i,
  /\bsecret trick doctors hate\b/i,
];

export function canonicalizeUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl.trim());
    url.hash = "";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    const keysToDelete: string[] = [];
    for (const key of url.searchParams.keys()) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith("utm_")) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) url.searchParams.delete(key);
    url.searchParams.sort();
    // Drop trailing slash on non-root paths
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      url.pathname = url.pathname.slice(0, -1);
    }
    return url.toString();
  } catch {
    return rawUrl.trim();
  }
}

export interface SourceScoreResult {
  readonly canonicalUrl: string;
  readonly domain: string;
  readonly sourceTier: ResearchSourceTier;
  readonly authorityScore: number;
  readonly isSpam: boolean;
  readonly reason?: string;
}

export function scoreAndClassifySource(input: {
  readonly url: string;
  readonly title: string;
  readonly snippet?: string;
  readonly contentType?: "html" | "pdf" | "text" | "local";
}): SourceScoreResult {
  const canonicalUrl = canonicalizeUrl(input.url);
  const domain = extractDomain(canonicalUrl).toLowerCase();
  const textSample = `${input.title} ${input.snippet ?? ""}`.toLowerCase();

  // Check spam rejection signals first
  if (SPAM_DOMAIN_PATTERNS.some((p) => p.test(domain) || p.test(canonicalUrl))) {
    return {
      canonicalUrl,
      domain,
      sourceTier: "low_trust",
      authorityScore: 0.05,
      isSpam: true,
      reason: "Domain matches low-trust/spam pattern.",
    };
  }
  if (SPAM_TITLE_PATTERNS.some((p) => p.test(textSample))) {
    return {
      canonicalUrl,
      domain,
      sourceTier: "low_trust",
      authorityScore: 0.08,
      isSpam: true,
      reason: "Title/snippet matches SEO spam or affiliate listicle pattern.",
    };
  }
  // Excessive keyword stuffing check
  const words = textSample.split(/\s+/).filter((w) => w.length > 3);
  if (words.length >= 16) {
    const uniqueRatio = new Set(words).size / words.length;
    if (uniqueRatio < 0.35) {
      return {
        canonicalUrl,
        domain,
        sourceTier: "low_trust",
        authorityScore: 0.1,
        isSpam: true,
        reason: "Excessive keyword repetition detected.",
      };
    }
  }

  // Tier 1: Academic / Official / Gov / Standards
  if (OFFICIAL_OR_ACADEMIC_PATTERNS.some((p) => p.test(domain))) {
    const isAcademic = /arxiv|pubmed|nature|science|ieee|acm|doi|\.edu$|\.ac\./i.test(domain);
    return {
      canonicalUrl,
      domain,
      sourceTier: isAcademic ? "academic" : "official",
      authorityScore: isAcademic ? 0.94 : 0.95,
      isSpam: false,
    };
  }

  // Tier 1: Primary docs / vendor specs / PDFs / release notes
  const isPdf = input.contentType === "pdf" || /\.pdf(\?|$)/i.test(canonicalUrl);
  const isPrimaryPath =
    /\/(docs|documentation|spec|specs|whitepaper|papers|releases|changelog|pricing|legal|terms|sec|filings|api)\b/i.test(
      canonicalUrl,
    );
  if (PRIMARY_DOC_PATTERNS.some((p) => p.test(domain)) || (isPdf && isPrimaryPath)) {
    return {
      canonicalUrl,
      domain,
      sourceTier: "primary",
      authorityScore: isPdf ? 0.92 : 0.88,
      isSpam: false,
    };
  }

  if (isPdf) {
    return {
      canonicalUrl,
      domain,
      sourceTier: "primary",
      authorityScore: 0.82,
      isSpam: false,
    };
  }

  // Tier 2: Reputable press
  if (
    REPUTABLE_PRESS_DOMAINS.has(domain) ||
    [...REPUTABLE_PRESS_DOMAINS].some((d) => domain.endsWith(`.${d}`))
  ) {
    return {
      canonicalUrl,
      domain,
      sourceTier: "reputable_press",
      authorityScore: 0.78,
      isSpam: false,
    };
  }

  // Check if clearly secondary blog/forum/tutorial
  const isSecondaryHost =
    /(^|\.)(medium\.com|substack\.com|dev\.to|hashnode\.dev|wordpress\.com|blogspot\.com|reddit\.com|hackernews\.|news\.ycombinator\.com)$/i.test(
      domain,
    ) || /\/blog\//i.test(canonicalUrl);
  if (isSecondaryHost) {
    return {
      canonicalUrl,
      domain,
      sourceTier: "secondary",
      authorityScore: 0.5,
      isSpam: false,
    };
  }

  return {
    canonicalUrl,
    domain,
    sourceTier: isPrimaryPath ? "primary" : "secondary",
    authorityScore: isPrimaryPath ? 0.8 : 0.6,
    isSpam: false,
  };
}

export function isAuthoritativeTier(tier: ResearchSourceTier | undefined): boolean {
  return (
    tier === "primary" || tier === "official" || tier === "academic" || tier === "reputable_press"
  );
}

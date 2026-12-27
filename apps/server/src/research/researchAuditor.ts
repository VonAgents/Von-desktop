// @effect-diagnostics globalDate:off -- Plain helper parses and compares publication dates outside Effect.
import type {
  ResearchAuditIssue,
  ResearchClaim,
  ResearchRubricItem,
  ResearchScorecard,
  ResearchSource,
} from "@von/contracts";
import { extractCitationIndices } from "./ResearchCitations.ts";
import { isAuthoritativeTier } from "./sourceScorer.ts";

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "from",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "been",
  "will",
  "would",
  "could",
  "should",
  "about",
  "into",
  "than",
  "then",
  "them",
  "they",
  "their",
  "there",
  "when",
  "where",
  "which",
  "while",
  "also",
  "only",
  "some",
  "more",
  "most",
  "such",
  "over",
  "after",
  "before",
  "between",
  "under",
  "very",
  "not",
  "but",
  "can",
  "its",
  "our",
  "your",
]);

function normalizeTextForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^a-z0-9%$€£.,'\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contentTokens(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

function monthsBetween(isoDate: string, now: Date): number | null {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) {
    const yearMatch = isoDate.match(/^(\d{4})$/);
    if (!yearMatch?.[1]) return null;
    return (now.getUTCFullYear() - Number(yearMatch[1])) * 12 + now.getUTCMonth();
  }
  const d = new Date(parsed);
  return (now.getUTCFullYear() - d.getUTCFullYear()) * 12 + (now.getUTCMonth() - d.getUTCMonth());
}

export function isSourceStale(
  source: ResearchSource,
  staleThresholdMonths: number,
  now: Date = new Date(),
): boolean {
  if (!source.publishedDate) return false;
  const age = monthsBetween(source.publishedDate, now);
  return age !== null && age > staleThresholdMonths;
}

/**
 * Extracts quoted phrases (>= 15 chars) from text for verbatim verification.
 */
export function extractQuotedPhrases(text: string): ReadonlyArray<string> {
  const quotes: string[] = [];
  const regex = /[""\u201C]([^""\u201D]{15,320})[""\u201D]/g;
  for (const match of text.matchAll(regex)) {
    const q = match[1]?.trim();
    if (q) quotes.push(q);
  }
  return quotes;
}

/**
 * Checks whether a quoted phrase appears verbatim (after whitespace/punctuation normalization)
 * in at least one passage of the given sources.
 */
export function verifyQuoteInSources(
  quote: string,
  sources: ReadonlyArray<ResearchSource>,
): { readonly matched: boolean; readonly sourceIndex?: number; readonly passageId?: string } {
  const normQuote = normalizeTextForMatch(quote);
  if (!normQuote) return { matched: true };
  for (const source of sources) {
    const candidates =
      source.passages && source.passages.length > 0
        ? source.passages
        : [{ id: "snippet", text: source.snippet }];
    for (const p of candidates) {
      if (normalizeTextForMatch(p.text).includes(normQuote)) {
        return { matched: true, sourceIndex: source.index, passageId: p.id };
      }
    }
  }
  return { matched: false };
}

/**
 * Extracts simple numeric metric pairs (e.g. `latency: 42 ms`, `market share is 23%`, `cost $19`)
 * to detect internal numeric contradictions across Executive Summary, body, and tables.
 */
function extractMetricAssertions(markdown: string): Array<{
  readonly label: string;
  readonly value: string;
  readonly normalizedNumber: number;
  readonly unit: string;
  readonly line: string;
}> {
  const assertions: Array<{
    readonly label: string;
    readonly value: string;
    readonly normalizedNumber: number;
    readonly unit: string;
    readonly line: string;
  }> = [];
  const lines = markdown.split(/\r?\n/);
  const pattern =
    /\b([a-z][a-z\s_-]{2,24}?)\s*(?::|=|is|was|reached|at|costs?|priced at)\s*([$€£]?\d+(?:[.,]\d+)?)\s*(%|ms|s|gb|mb|tb|users|million|billion|k|x|usd|eur)?\b/gi;
  const tablePattern =
    /^\|\s*([^|]{2,28}?)\s*\|\s*([$€£]?\d+(?:[.,]\d+)?)\s*(%|ms|s|gb|mb|tb|million|billion|k|x|usd|eur)?\s*\|/i;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("<!--") || /^\|[\s:-]+\|/.test(line)) continue;
    const tMatch = line.match(tablePattern);
    if (tMatch?.[1] && tMatch[2]) {
      const label = tMatch[1]
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      const num = Number.parseFloat(tMatch[2].replace(/[$€£,]/g, ""));
      const unit = (tMatch[3] ?? "").toLowerCase();
      if (label.length >= 3 && Number.isFinite(num) && !STOP_WORDS.has(label)) {
        assertions.push({ label, value: `${tMatch[2]}${unit}`, normalizedNumber: num, unit, line });
      }
      continue;
    }
    for (const match of line.matchAll(pattern)) {
      const label = (match[1] ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      const numRaw = match[2] ?? "";
      const num = Number.parseFloat(numRaw.replace(/[$€£,]/g, ""));
      const unit = (match[3] ?? "").toLowerCase();
      // Ignore trivial years / round numbers / indices
      if (label.length < 3 || !Number.isFinite(num) || (num >= 1990 && num <= 2035 && !unit)) {
        continue;
      }
      assertions.push({ label, value: `${numRaw}${unit}`, normalizedNumber: num, unit, line });
    }
  }
  return assertions;
}

export interface AuditRunResult {
  readonly issues: ResearchAuditIssue[];
  readonly claims: ResearchClaim[];
  readonly scorecard: ResearchScorecard;
}

export function auditReport(params: {
  readonly markdown: string;
  readonly sources: ReadonlyArray<ResearchSource>;
  readonly claims: ReadonlyArray<ResearchClaim>;
  readonly rubric: ReadonlyArray<ResearchRubricItem>;
  readonly staleThresholdMonths: number;
  readonly spamRejected: number;
  readonly repairLoopsRun: number;
  readonly now?: Date;
}): AuditRunResult {
  const now = params.now ?? new Date();
  const issues: ResearchAuditIssue[] = [];
  const sourceByIndex = new Map(params.sources.map((s) => [s.index, s]));
  let issueCounter = 1;
  const pushIssue = (
    severity: "critical" | "warning",
    kind: ResearchAuditIssue["kind"],
    detail: string,
    claimId?: string,
  ) => {
    issues.push({
      id: `audit-${issueCounter++}`,
      severity,
      kind,
      ...(claimId ? { claimId } : {}),
      detail,
      resolved: false,
    });
  };

  // 1. Check all citation references in markdown exist
  const citedIndices = extractCitationIndices(params.markdown);
  for (const idx of citedIndices) {
    if (!sourceByIndex.has(idx)) {
      pushIssue(
        "critical",
        "broken_url",
        `Citation [${idx}] does not correspond to any gathered source.`,
      );
    }
  }

  // 2. Verify every verbatim quote in markdown
  const markdownQuotes = extractQuotedPhrases(params.markdown);
  for (const quote of markdownQuotes) {
    const verification = verifyQuoteInSources(quote, params.sources);
    if (!verification.matched) {
      pushIssue(
        "critical",
        "quote_mismatch",
        `Quoted phrase was not found verbatim in any cited source: "${quote.slice(0, 90)}"`,
      );
    }
  }

  // 3. Audit individual claims for entailment, quote accuracy, staleness, source count & tier
  const auditedClaims: ResearchClaim[] = [];
  let multiSourceVerified = 0;
  let singleSourceFlagged = 0;
  let conflictsFound = 0;

  for (const claim of params.claims) {
    const linkedSources = claim.sourceIndices
      .map((i) => sourceByIndex.get(i))
      .filter((s): s is ResearchSource => s !== undefined);

    if (linkedSources.length === 0) {
      pushIssue(
        "critical",
        "unsupported",
        `Claim has no valid supporting source: "${claim.text.slice(0, 100)}"`,
        claim.id,
      );
      auditedClaims.push({ ...claim, confidence: "low" });
      continue;
    }

    // Check entailment overlap against linked passages
    const claimTokens = contentTokens(claim.text);
    const corpusText = linkedSources
      .map((s) =>
        s.passages && s.passages.length > 0 ? s.passages.map((p) => p.text).join(" ") : s.snippet,
      )
      .join(" ");
    const sourceTokens = contentTokens(corpusText);
    const overlapCount = [...claimTokens].filter((t) => sourceTokens.has(t)).length;
    const overlapRatio = claimTokens.size > 0 ? overlapCount / claimTokens.size : 1;
    if (claimTokens.size >= 4 && overlapRatio < 0.2) {
      pushIssue(
        "critical",
        "entailment_mismatch",
        `Claim lacks lexical/entity support in cited sources (${Math.round(overlapRatio * 100)}% overlap): "${claim.text.slice(0, 100)}"`,
        claim.id,
      );
    }

    // Check any attached verbatim quote
    for (const ref of claim.passages) {
      if (ref.quote.length >= 15) {
        const src = sourceByIndex.get(ref.sourceIndex);
        if (src && !verifyQuoteInSources(ref.quote, [src]).matched) {
          pushIssue(
            "critical",
            "quote_mismatch",
            `Claim quote mismatch against source [${ref.sourceIndex}]: "${ref.quote.slice(0, 90)}"`,
            claim.id,
          );
        }
      }
    }

    // Check single-source / secondary-only
    const uniqueDomains = new Set(linkedSources.map((s) => s.domain));
    if (uniqueDomains.size < 2) {
      singleSourceFlagged += 1;
      pushIssue(
        "warning",
        "single_source",
        `Claim relies on a single independent domain (${linkedSources[0]?.domain}): "${claim.text.slice(0, 90)}"`,
        claim.id,
      );
    } else {
      multiSourceVerified += 1;
    }

    if (!linkedSources.some((s) => isAuthoritativeTier(s.sourceTier))) {
      pushIssue(
        "warning",
        "secondary_only",
        `Claim relies only on secondary sources (no primary/official/academic backing): "${claim.text.slice(0, 90)}"`,
        claim.id,
      );
    }

    const allStale = linkedSources.every((s) => isSourceStale(s, params.staleThresholdMonths, now));
    const anyStale = linkedSources.some((s) => isSourceStale(s, params.staleThresholdMonths, now));
    if (allStale) {
      pushIssue(
        "warning",
        "stale_source",
        `All cited sources for this claim are older than ${params.staleThresholdMonths} months.`,
        claim.id,
      );
    }

    if (claim.confidence === "conflicting") {
      conflictsFound += 1;
    }

    auditedClaims.push({
      ...claim,
      ...(anyStale ? { staleFlag: true } : {}),
    });
  }

  // 4. Internal numeric consistency check across summary/body/tables
  const metrics = extractMetricAssertions(params.markdown);
  const byLabel = new Map<string, typeof metrics>();
  for (const m of metrics) {
    const bucket = byLabel.get(m.label) ?? [];
    bucket.push(m);
    byLabel.set(m.label, bucket);
  }
  for (const [label, entries] of byLabel) {
    if (entries.length < 2) continue;
    const byUnit = new Map<string, Set<number>>();
    for (const e of entries) {
      const nums = byUnit.get(e.unit) ?? new Set<number>();
      nums.add(e.normalizedNumber);
      byUnit.set(e.unit, nums);
    }
    for (const [unit, nums] of byUnit) {
      if (nums.size >= 2) {
        const values = [...nums].sort((a, b) => a - b);
        const min = values[0]!;
        const max = values[values.length - 1]!;
        // Ignore if the line or a disclosed verification note already flags the discrepancy
        const disclosedPattern = new RegExp(
          `discrepancy disclosed[^\\n]*${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
          "i",
        );
        const alreadyDisclosed =
          disclosedPattern.test(params.markdown) ||
          entries.some((e) =>
            /\b(conflict|discrepanc|differ|range|between|versus|vs\.?|dispute|variance)\b/i.test(
              e.line,
            ),
          );
        if (!alreadyDisclosed && Math.abs(max - min) > 0.01) {
          pushIssue(
            "critical",
            "numeric_inconsistency",
            `Internal numeric mismatch for "${label}": found conflicting values ${values.map((v) => `${v}${unit}`).join(" vs ")}.`,
          );
        }
      }
    }
  }

  const criticalDefectsOpen = issues.filter((i) => i.severity === "critical" && !i.resolved).length;
  const warningCount = issues.filter((i) => i.severity === "warning" && !i.resolved).length;
  const unresolvedGaps = params.rubric.filter((r) => r.status === "unverified_gap").length;
  const primarySourcesCount = params.sources.filter((s) =>
    isAuthoritativeTier(s.sourceTier),
  ).length;
  const secondarySourcesCount = params.sources.length - primarySourcesCount;

  const scorecard: ResearchScorecard = {
    claimsAudited: auditedClaims.length,
    multiSourceVerified,
    singleSourceFlagged,
    conflictsFound,
    unresolvedGaps,
    criticalDefectsOpen,
    warningCount,
    repairLoopsRun: params.repairLoopsRun,
    spamRejected: params.spamRejected,
    primarySourcesCount,
    secondarySourcesCount,
  };

  return { issues, claims: auditedClaims, scorecard };
}

/**
 * Automated self-repair loop: removes/softens unverified quotes, strips broken citation refs,
 * explicitly flags numeric inconsistencies as discrepancies, and marks unsupported claims.
 * Runs up to `maxLoops` (default 2) until `criticalDefectsOpen === 0`.
 */
export function repairReportWithAudit(params: {
  readonly markdown: string;
  readonly sources: ReadonlyArray<ResearchSource>;
  readonly claims: ReadonlyArray<ResearchClaim>;
  readonly rubric: ReadonlyArray<ResearchRubricItem>;
  readonly staleThresholdMonths: number;
  readonly spamRejected: number;
  readonly maxLoops?: number;
  readonly now?: Date;
}): {
  readonly markdown: string;
  readonly audit: AuditRunResult;
} {
  const maxLoops = params.maxLoops ?? 2;
  let markdown = params.markdown;
  let claims = [...params.claims];
  let repairLoopsRun = 0;

  let audit = auditReport({
    markdown,
    sources: params.sources,
    claims,
    rubric: params.rubric,
    staleThresholdMonths: params.staleThresholdMonths,
    spamRejected: params.spamRejected,
    repairLoopsRun,
    ...(params.now ? { now: params.now } : {}),
  });

  while (audit.scorecard.criticalDefectsOpen > 0 && repairLoopsRun < maxLoops) {
    repairLoopsRun += 1;
    const validIndices = new Set(params.sources.map((s) => s.index));

    for (const issue of audit.issues) {
      if (issue.severity !== "critical" || issue.resolved) continue;

      if (issue.kind === "broken_url") {
        markdown = markdown.replace(/\[(\d+)\]/g, (full, num) =>
          validIndices.has(Number(num)) ? full : "",
        );
      } else if (issue.kind === "quote_mismatch") {
        const quoteMatch = issue.detail.match(/:\s*"([^"]+)"/);
        const fragment = quoteMatch?.[1];
        if (fragment) {
          // Remove quotation marks around unverified phrase and disclose it was paraphrased
          const escaped = fragment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          markdown = markdown.replace(
            new RegExp(`[""\\u201C]${escaped}[^""\\u201D]*[""\\u201D]`, "g"),
            "[quote removed by verification auditor: paraphrase not confirmed verbatim]",
          );
          if (issue.claimId) {
            claims = claims.map((c) =>
              c.id === issue.claimId
                ? {
                    ...c,
                    passages: c.passages.filter((p) => !p.quote.includes(fragment)),
                    confidence: "low",
                  }
                : c,
            );
          }
        }
      } else if (issue.kind === "numeric_inconsistency") {
        const labelMatch = issue.detail.match(/for "([^"]+)"/);
        const label = labelMatch?.[1];
        if (label) {
          markdown += `\n\n> **Verification note (discrepancy disclosed):** Conflicting figures were detected for **${label}** across sections/sources; verify directly against the linked primary documents.\n`;
        }
      } else if (
        (issue.kind === "unsupported" || issue.kind === "entailment_mismatch") &&
        issue.claimId
      ) {
        claims = claims.filter((c) => c.id !== issue.claimId);
      }
    }

    audit = auditReport({
      markdown,
      sources: params.sources,
      claims,
      rubric: params.rubric,
      staleThresholdMonths: params.staleThresholdMonths,
      spamRejected: params.spamRejected,
      repairLoopsRun,
      ...(params.now ? { now: params.now } : {}),
    });
  }

  return { markdown, audit };
}

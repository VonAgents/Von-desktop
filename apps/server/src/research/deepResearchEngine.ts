// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Plain async research loop uses node:crypto IDs and wall-clock budget checks.
import * as NodeCrypto from "node:crypto";
import type {
  ResearchAuditIssue,
  ResearchBudget,
  ResearchClaim,
  ResearchDepth,
  ResearchExecuteResult,
  ResearchPassage,
  ResearchProgressEvent,
  ResearchRoundRecord,
  ResearchRubricItem,
  ResearchRunRecord,
  ResearchRunStatus,
  ResearchScope,
  ResearchScorecard,
  ResearchSource,
  SearchProviderKind,
} from "@von/contracts";
import { extractDomain, inspectUntrustedWebContent } from "./ResearchCitations.ts";
import { readFullPage, type ExtractedPage } from "./pageReader.ts";
import {
  buildRubric,
  generateAdversarialQueries,
  generateMultiAngleQueries,
  normalizeQueryKey,
  resolveBudget,
} from "./queryPlanner.ts";
import { isSourceStale, repairReportWithAudit } from "./researchAuditor.ts";
import type { SafeFetchOptions } from "./safeFetch.ts";
import { searchWebBackend, type RawSearchResult } from "./searchBackends.ts";
import { canonicalizeUrl, isAuthoritativeTier, scoreAndClassifySource } from "./sourceScorer.ts";

export interface ResearchCheckpointStore {
  readonly saveRun: (run: ResearchRunRecord) => Promise<void>;
  readonly loadRun: (runId: string) => Promise<ResearchRunRecord | null>;
  readonly listRuns: (filter: {
    readonly threadId?: string;
    readonly projectId?: string;
    readonly limit?: number;
  }) => Promise<ReadonlyArray<ResearchRunRecord>>;
}

export interface DeepResearchRunOptions {
  readonly runId?: string;
  readonly threadId: string;
  readonly projectId?: string | null;
  readonly query: string;
  readonly depth: ResearchDepth;
  readonly scope: ResearchScope;
  readonly folderPath?: string;
  readonly maxMinutes?: number;
  readonly provider: SearchProviderKind;
  readonly apiKey: string | null;
  readonly endpoint: string | null;
  readonly store: ResearchCheckpointStore;
  readonly onProgress?: (event: ResearchProgressEvent) => void;
  readonly safeFetchOptions?: SafeFetchOptions;
  readonly enablePlaywrightFallback?: boolean;
  /** Optional custom search function for deterministic testing or custom search overrides. */
  readonly searchImpl?: (query: string) => Promise<ReadonlyArray<RawSearchResult>>;
  /** Optional custom page fetcher for deterministic testing. */
  readonly fetchPageImpl?: (url: string) => Promise<ExtractedPage>;
  /** Optional local folder document reader when scope is "local" or "both". */
  readonly localSourcesProvider?: (
    folderPath: string,
    query: string,
  ) => Promise<ReadonlyArray<ResearchSource>>;
  /** Optional injected claim overrides (e.g. for LLM synthesis or tests). */
  readonly synthesizeImpl?: (context: {
    readonly query: string;
    readonly sources: ReadonlyArray<ResearchSource>;
    readonly rubric: ReadonlyArray<ResearchRubricItem>;
    readonly contradictions: ReadonlyArray<ContradictionEntry>;
  }) => Promise<{ readonly markdown: string; readonly claims: ReadonlyArray<ResearchClaim> }>;
  /** Optional starting date override for deterministic tests. */
  readonly now?: () => Date;
  /** Optional resume from existing SQLite run record. */
  readonly resumeFrom?: ResearchRunRecord;
  /** Control signals shared with pause / finishEarly / cancel RPCs. */
  readonly control?: RunControlState;
}

export interface ContradictionEntry {
  readonly topic: string;
  readonly sourceA: number;
  readonly statementA: string;
  readonly sourceB: number;
  readonly statementB: string;
  readonly note: string;
}

export interface RunControlState {
  paused: boolean;
  finishEarly: boolean;
  cancelled: boolean;
  readonly abortController: AbortController;
}

const activeRunControls = new Map<string, RunControlState>();

export function getActiveRunControl(runId: string): RunControlState | undefined {
  return activeRunControls.get(runId);
}

export function createRunControl(): RunControlState {
  return {
    paused: false,
    finishEarly: false,
    cancelled: false,
    abortController: new AbortController(),
  };
}

/**
 * Simple in-process bounded concurrency queue.
 */
async function runWithConcurrency<T, R>(
  items: ReadonlyArray<T>,
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let cursor = 0;
  const runWorker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      const item = items[idx]!;
      results[idx] = await worker(item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => runWorker()),
  );
  return results;
}

function detectContradictions(sources: ReadonlyArray<ResearchSource>): ContradictionEntry[] {
  const entries: ContradictionEntry[] = [];
  // Detect percentage / cost / boolean claim divergences on overlapping topics
  const metricByTopic = new Map<
    string,
    Array<{ sourceIndex: number; value: number; unit: string; sentence: string }>
  >();

  for (const s of sources) {
    const corpus = s.passages?.map((p) => p.text).join(" ") || s.snippet;
    const sentences = corpus.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const match = sentence.match(
        /\b(cost|price|pricing|latency|adoption|growth|market share|efficiency|accuracy|overhead|margin)\b[^.]{0,40}?(\d+(?:\.\d+)?)\s*(%|ms|usd|million|billion|\$)?/i,
      );
      if (match?.[1] && match[2]) {
        const topic = match[1].toLowerCase();
        const value = Number.parseFloat(match[2]);
        const unit = (match[3] ?? "").toLowerCase();
        if (!Number.isFinite(value)) continue;
        const arr = metricByTopic.get(topic) ?? [];
        arr.push({ sourceIndex: s.index, value, unit, sentence: sentence.trim().slice(0, 180) });
        metricByTopic.set(topic, arr);
      }
    }
  }

  for (const [topic, items] of metricByTopic) {
    const uniqueSources = new Map<number, (typeof items)[number]>();
    for (const item of items) {
      if (!uniqueSources.has(item.sourceIndex)) uniqueSources.set(item.sourceIndex, item);
    }
    const distinct = [...uniqueSources.values()];
    if (distinct.length < 2) continue;
    for (let i = 0; i < distinct.length; i += 1) {
      for (let j = i + 1; j < distinct.length; j += 1) {
        const a = distinct[i]!;
        const b = distinct[j]!;
        if (a.unit !== b.unit) continue;
        if (a.value > 0 && Math.abs(a.value - b.value) / Math.max(a.value, b.value) >= 0.25) {
          entries.push({
            topic,
            sourceA: a.sourceIndex,
            statementA: a.sentence,
            sourceB: b.sourceIndex,
            statementB: b.sentence,
            note: `Sources [${a.sourceIndex}] (${a.value}${a.unit}) and [${b.sourceIndex}] (${b.value}${b.unit}) diverge materially on ${topic}.`,
          });
          break;
        }
      }
      if (entries.length >= 6) break;
    }
  }
  return entries;
}

function updateRubricCoverage(
  rubric: ResearchRubricItem[],
  sources: ReadonlyArray<ResearchSource>,
  query: string,
): ResearchRubricItem[] {
  const topicWords = query
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  return rubric.map((item) => {
    const itemWords = `${item.question} ${item.requiredEvidence}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const matching = sources.filter((s) => {
      const hay =
        `${s.title} ${s.snippet} ${(s.passages ?? []).map((p) => p.text).join(" ")}`.toLowerCase();
      const matchesTopic = topicWords.length === 0 || topicWords.some((w) => hay.includes(w));
      const matchesKind =
        item.requiredEvidence === "primary"
          ? isAuthoritativeTier(s.sourceTier)
          : item.requiredEvidence === "quantitative"
            ? /\d+%|\$\d|\d+\.\d+|\b(benchmark|metric|latency|price|cost|growth)\b/i.test(hay)
            : item.requiredEvidence === "comparative"
              ? /\b(vs|versus|alternative|compare|trade-?off|criticism|limitation|risk|fail|however|drawback)\b/i.test(
                  hay,
                )
              : matchesTopic || itemWords.some((w) => hay.includes(w));
      return matchesTopic && matchesKind;
    });
    const uniqueDomains = new Set(matching.map((s) => s.domain));
    const supportingSourceIndices = matching.map((s) => s.index);
    const status: ResearchRubricItem["status"] =
      uniqueDomains.size >= item.minIndependentSources
        ? "satisfied"
        : uniqueDomains.size > 0
          ? "partial"
          : "open";
    return {
      ...item,
      status,
      supportingSourceIndices,
    };
  });
}

function buildClaimsFromSources(
  sources: ReadonlyArray<ResearchSource>,
  rubric: ReadonlyArray<ResearchRubricItem>,
  contradictions: ReadonlyArray<ContradictionEntry>,
): ResearchClaim[] {
  const claims: ResearchClaim[] = [];
  let counter = 1;
  const contradictionSources = new Set<number>();
  for (const c of contradictions) {
    contradictionSources.add(c.sourceA);
    contradictionSources.add(c.sourceB);
  }

  for (const item of rubric) {
    const indices = (item.supportingSourceIndices ?? []).slice(0, 4);
    if (indices.length === 0) continue;
    const supporting = indices
      .map((idx) => sources.find((s) => s.index === idx))
      .filter((s): s is ResearchSource => s !== undefined);
    const primary = supporting[0];
    if (!primary) continue;
    const bestPassage: ResearchPassage = primary.passages?.[0] ?? {
      id: "p1",
      text: primary.snippet,
    };
    const isConflicting = supporting.some((s) => contradictionSources.has(s.index));
    const uniqueDomains = new Set(supporting.map((s) => s.domain));
    claims.push({
      id: `c${counter++}`,
      section: item.id,
      text: `${primary.title}: ${bestPassage.text.slice(0, 220).replace(/\s+/g, " ").trim()}`,
      claimType:
        item.requiredEvidence === "quantitative"
          ? "metric"
          : item.requiredEvidence === "primary"
            ? "fact"
            : "synthesis",
      sourceIndices: supporting.map((s) => s.index),
      passages: [
        {
          sourceIndex: primary.index,
          passageId: bestPassage.id,
          quote: bestPassage.text.slice(0, 140).trim(),
        },
      ],
      confidence: isConflicting
        ? "conflicting"
        : uniqueDomains.size >= 2
          ? "high"
          : isAuthoritativeTier(primary.sourceTier)
            ? "medium"
            : "low",
      ...(isConflicting ? { conflictNote: "Disagreement detected across sources." } : {}),
    });
  }
  return claims;
}

function synthesizeEvidenceFirstReport(params: {
  readonly query: string;
  readonly depth: ResearchDepth;
  readonly provider: SearchProviderKind;
  readonly sources: ReadonlyArray<ResearchSource>;
  readonly rubric: ReadonlyArray<ResearchRubricItem>;
  readonly rounds: ReadonlyArray<ResearchRoundRecord>;
  readonly contradictions: ReadonlyArray<ContradictionEntry>;
  readonly spamRejected: number;
  readonly elapsedMs: number;
  readonly staleThresholdMonths: number;
  readonly stopReason?: string;
  readonly now: Date;
}): { readonly markdown: string; readonly claims: ResearchClaim[] } {
  const claims = buildClaimsFromSources(params.sources, params.rubric, params.contradictions);
  const authoritative = params.sources.filter((s) => isAuthoritativeTier(s.sourceTier));
  const secondary = params.sources.filter((s) => !isAuthoritativeTier(s.sourceTier));
  const satisfiedCount = params.rubric.filter((r) => r.status === "satisfied").length;
  const gaps = params.rubric.filter((r) => r.status !== "satisfied");
  const confidence =
    gaps.length === 0 && authoritative.length >= 2 && params.contradictions.length === 0
      ? "High"
      : authoritative.length >= 1
        ? "Medium"
        : "Low";
  const queriesRun = params.rounds.reduce((sum, r) => sum + r.queriesRun.length, 0);
  const urlsEvaluated = params.rounds.reduce((sum, r) => sum + r.urlsEvaluated, 0);
  const pdfCount = params.sources.filter((s) => s.contentType === "pdf").length;

  const sections: string[] = [];

  // 1. Executive Summary
  sections.push(
    [
      `# Deep Research Report: ${params.query}`,
      "",
      "## 1. Executive Summary",
      "",
      `**Overall Confidence:** ${confidence} · **Coverage:** ${satisfiedCount}/${params.rubric.length} rubric questions verified · **Sources:** ${params.sources.length} (${authoritative.length} primary/authoritative, ${secondary.length} secondary)`,
      "",
      params.sources.length > 0
        ? params.sources
            .slice(0, 3)
            .map(
              (s) =>
                `- **${s.title}** (${s.domain}${s.publishedDate ? `, ${s.publishedDate}` : ""}): ${(s.passages?.[0]?.text ?? s.snippet).slice(0, 220).replace(/\s+/g, " ").trim()} [${s.index}]`,
            )
            .join("\n")
        : "No verifiable sources were retrieved for this query.",
    ].join("\n"),
  );

  // 2. Methodology & Research Audit Log
  sections.push(
    [
      "## 2. Methodology & Research Audit Log",
      "",
      `| Metric | Value |`,
      `| --- | --- |`,
      `| Depth profile | ${params.depth} |`,
      `| Rounds completed | ${params.rounds.length} |`,
      `| Queries executed | ${queriesRun} |`,
      `| Candidate URLs evaluated | ${urlsEvaluated} |`,
      `| Spam / low-trust rejected | ${params.spamRejected} |`,
      `| Full pages & PDFs read | ${params.sources.filter((s) => s.fetchedFullText).length} (${pdfCount} PDFs) |`,
      `| Primary / authoritative ratio | ${params.sources.length > 0 ? Math.round((authoritative.length / params.sources.length) * 100) : 0}% |`,
      `| Search backend | ${params.provider} |`,
      `| Duration | ${(params.elapsedMs / 1000).toFixed(1)}s |`,
      ...(params.stopReason ? [`| Stop condition | ${params.stopReason} |`] : []),
    ].join("\n"),
  );

  // 3. Key Findings at a Glance
  sections.push(
    [
      "## 3. Key Findings at a Glance",
      "",
      "| # | Sub-Question | Status | Supporting Sources |",
      "| --- | --- | --- | --- |",
      ...params.rubric.map(
        (r, i) =>
          `| ${i + 1} | ${r.question.replace(/\|/g, "\\|")} | ${r.status} | ${
            (r.supportingSourceIndices ?? [])
              .slice(0, 5)
              .map((idx) => `[${idx}]`)
              .join(" ") || "None"
          } |`,
      ),
    ].join("\n"),
  );

  // 4. Deep Analysis by Sub-Question
  const analysisBlocks: string[] = ["## 4. Deep Analysis by Sub-Question", ""];
  for (const item of params.rubric) {
    analysisBlocks.push(`### ${item.question}`);
    analysisBlocks.push("");
    const indices = (item.supportingSourceIndices ?? []).slice(0, 5);
    if (indices.length === 0) {
      analysisBlocks.push(
        `*No sufficient evidence gathered for this sub-question (${item.status}).*`,
      );
    } else {
      for (const idx of indices) {
        const src = params.sources.find((s) => s.index === idx);
        if (!src) continue;
        const passage = src.passages?.[0]?.text ?? src.snippet;
        const staleNote = isSourceStale(src, params.staleThresholdMonths, params.now)
          ? " *(stale date warning)*"
          : "";
        analysisBlocks.push(
          `- **${src.title}** (${src.sourceTier ?? "secondary"}, ${src.publishedDate ?? "undated"})${staleNote}: ${passage.slice(0, 420).replace(/\s+/g, " ").trim()} [${src.index}]`,
        );
      }
    }
    analysisBlocks.push("");
  }
  sections.push(analysisBlocks.join("\n"));

  // 5. Counter-Arguments, Risks & Contradictions
  const contraLines: string[] = ["## 5. Counter-Arguments, Risks & Contradictions", ""];
  if (params.contradictions.length > 0) {
    contraLines.push(
      "| Topic | Source A | Source B | Discrepancy Note |",
      "| --- | --- | --- | --- |",
      ...params.contradictions.map(
        (c) =>
          `| ${c.topic} | [${c.sourceA}] ${c.statementA.replace(/\|/g, "\\|").slice(0, 90)} | [${c.sourceB}] ${c.statementB.replace(/\|/g, "\\|").slice(0, 90)} | ${c.note.replace(/\|/g, "\\|")} |`,
      ),
    );
  } else {
    contraLines.push("No material numeric contradictions were detected across gathered sources.");
  }
  sections.push(contraLines.join("\n"));

  // 6. What Could Not Be Verified / Limitations
  const gapLines: string[] = ["## 6. What Could Not Be Verified / Limitations", ""];
  if (gaps.length > 0) {
    for (const g of gaps) {
      gapLines.push(
        `- **Unverified gap (${g.id}):** ${g.question} (${g.gapNote ?? `Insufficient independent authoritative sources (needed ${g.minIndependentSources}).`})`,
      );
    }
  }
  const undatedCount = params.sources.filter((s) => !s.publishedDate).length;
  if (undatedCount > 0) {
    gapLines.push(`- ${undatedCount} source(s) lacked an explicit publication date.`);
  }
  const staleCount = params.sources.filter((s) =>
    isSourceStale(s, params.staleThresholdMonths, params.now),
  ).length;
  if (staleCount > 0) {
    gapLines.push(
      `- ${staleCount} source(s) are older than ${params.staleThresholdMonths} months (stale-source warning).`,
    );
  }
  if (gaps.length === 0 && undatedCount === 0 && staleCount === 0) {
    gapLines.push("All rubric sub-questions met their independent source thresholds.");
  }
  sections.push(gapLines.join("\n"));

  // 7. Annotated Sources & Verification Appendix
  const sourceLines: string[] = ["## 7. Annotated Sources & Verification Appendix", ""];
  for (const s of params.sources) {
    const passage = s.passages?.[0];
    const flags: string[] = [];
    if (s.sourceTier) flags.push(s.sourceTier);
    if (s.discoveredVia === "citation_chase") flags.push("chased primary");
    if (s.contentType === "pdf") flags.push("PDF");
    if (s.warning) flags.push("untrusted instruction isolated");
    sourceLines.push(
      `- **[${s.index}] ${s.title}** (${s.domain}, ${s.publishedDate ?? "undated"}, ${flags.join(", ")}) ${s.url}${
        passage
          ? `\n  > Excerpt (${passage.id}): ${passage.text.slice(0, 200).replace(/\s+/g, " ").trim()}`
          : ""
      }`,
    );
  }
  sections.push(sourceLines.join("\n"));

  return { markdown: sections.join("\n\n"), claims };
}

function formatScorecardBanner(scorecard: ResearchScorecard): string {
  return [
    "---",
    `**Verification Scorecard:** ${scorecard.claimsAudited} claims audited · ${scorecard.multiSourceVerified} multi-source verified · ${scorecard.singleSourceFlagged} single-source flagged · ${scorecard.conflictsFound} conflicts · ${scorecard.unresolvedGaps} unresolved gaps disclosed · ${scorecard.criticalDefectsOpen} critical defects`,
  ].join("\n\n");
}

export async function runDeepResearchEngine(
  options: DeepResearchRunOptions,
): Promise<ResearchExecuteResult & { readonly run: ResearchRunRecord }> {
  const nowFn = options.now ?? (() => new Date());
  const startWall = Date.now();
  const runId = options.resumeFrom?.runId ?? options.runId ?? `res_${NodeCrypto.randomUUID()}`;
  const budget: ResearchBudget =
    options.resumeFrom?.budget ?? resolveBudget(options.depth, options.maxMinutes);
  const control = options.control ?? createRunControl();
  activeRunControls.set(runId, control);

  let rubric: ResearchRubricItem[] = options.resumeFrom
    ? [...options.resumeFrom.rubric]
    : buildRubric(options.query, options.depth);
  const rounds: ResearchRoundRecord[] = options.resumeFrom ? [...options.resumeFrom.rounds] : [];
  const sources: ResearchSource[] = options.resumeFrom ? [...options.resumeFrom.sources] : [];
  const seenCanonicalUrls = new Set(sources.map((s) => canonicalizeUrl(s.url)));
  const alreadyRunQueryKeys = new Set(
    rounds.flatMap((r) => r.queriesRun.map((q) => normalizeQueryKey(q))),
  );
  const hostFailureCounts = new Map<string, number>();
  let spamRejected = options.resumeFrom?.scorecard?.spamRejected ?? 0;
  let totalUrlsEvaluated = rounds.reduce((s, r) => s + r.urlsEvaluated, 0);
  let totalQueriesRun = rounds.reduce((s, r) => s + r.queriesRun.length, 0);
  let suspiciousWarning: string | undefined = options.resumeFrom?.suspiciousWarning;
  let stopReason: string | undefined = options.resumeFrom?.stopReason;
  const citationChaseQueue: Array<{ url: string; parentSourceIndex: number }> = [];

  const startedAt = options.resumeFrom?.startedAt ?? nowFn().toISOString();

  const emitProgress = (stage: string, status: ResearchRunStatus, message?: string) => {
    const rubricSatisfied = rubric.filter((r) => r.status === "satisfied").length;
    options.onProgress?.({
      runId,
      stage,
      round: rounds.length,
      maxRounds: budget.maxRounds,
      rubricSatisfied,
      rubricTotal: rubric.length,
      queriesRun: totalQueriesRun,
      urlsEvaluated: totalUrlsEvaluated,
      spamRejected,
      fullPagesRead: sources.filter((s) => s.fetchedFullText).length,
      claimsAudited: 0,
      defectsOpen: 0,
      elapsedMs: Date.now() - startWall,
      status,
      ...(message ? { message } : {}),
    });
  };

  const checkpoint = async (
    status: ResearchRunStatus,
    cursor: string,
    extra?: {
      answerMarkdown?: string;
      claims?: ResearchClaim[];
      auditIssues?: ResearchAuditIssue[];
      scorecard?: ResearchScorecard;
      completedAt?: string;
      errorDetail?: string;
    },
  ): Promise<ResearchRunRecord> => {
    const record: ResearchRunRecord = {
      runId,
      projectId: options.projectId ?? null,
      threadId: options.threadId,
      query: options.query,
      depth: options.depth,
      scope: options.scope,
      status,
      budget,
      rubric,
      rounds,
      sources,
      claims: extra?.claims ?? [],
      auditIssues: extra?.auditIssues ?? [],
      ...(extra?.scorecard ? { scorecard: extra.scorecard } : {}),
      answerMarkdown: extra?.answerMarkdown ?? "",
      ...(suspiciousWarning ? { suspiciousWarning } : {}),
      ...(stopReason ? { stopReason } : {}),
      checkpointCursor: cursor,
      ...(extra?.errorDetail ? { errorDetail: extra.errorDetail } : {}),
      startedAt,
      updatedAt: nowFn().toISOString(),
      ...(extra?.completedAt ? { completedAt: extra.completedAt } : {}),
    };
    await options.store.saveRun(record);
    return record;
  };

  const fetchSearch = async (query: string): Promise<ReadonlyArray<RawSearchResult>> => {
    if (options.searchImpl) return options.searchImpl(query);
    return searchWebBackend({
      provider: options.provider,
      query,
      apiKey: options.apiKey,
      endpoint: options.endpoint,
      maxResults: options.depth === "deep" ? 15 : 10,
      maxCharacters: 6000,
      signal: control.abortController.signal,
      ...(options.safeFetchOptions ? { safeFetchOptions: options.safeFetchOptions } : {}),
    });
  };

  const fetchFull = async (url: string): Promise<ExtractedPage> => {
    if (options.fetchPageImpl) return options.fetchPageImpl(url);
    return readFullPage(url, {
      ...options.safeFetchOptions,
      signal: control.abortController.signal,
      ...(options.enablePlaywrightFallback !== undefined
        ? { enablePlaywrightFallback: options.enablePlaywrightFallback }
        : {}),
    });
  };

  try {
    // Load local folder sources if requested
    if (
      (options.scope === "local" || options.scope === "both") &&
      options.folderPath &&
      options.localSourcesProvider
    ) {
      const localSources = await options.localSourcesProvider(options.folderPath, options.query);
      for (const ls of localSources) {
        if (seenCanonicalUrls.has(ls.url)) continue;
        seenCanonicalUrls.add(ls.url);
        sources.push({ ...ls, index: sources.length + 1 });
      }
    }

    const startRound = rounds.length + 1;
    // Stages 2–5: Adaptive Multi-Round Research Loop
    if (options.scope !== "local") {
      for (let roundNum = startRound; roundNum <= budget.maxRounds; roundNum += 1) {
        if (control.cancelled) {
          stopReason = "Cancelled by user";
          const cancelledRun = await checkpoint("cancelled", `round-${roundNum}`);
          emitProgress("Cancelled", "cancelled", stopReason);
          return {
            missingProvider: false,
            usedNativeSearch: false,
            answerMarkdown: "Research run was cancelled.",
            sources,
            runId,
            status: "cancelled",
            rubric,
            stopReason,
            run: cancelledRun,
          };
        }
        if (control.paused) {
          stopReason = "Paused by user";
          const pausedRun = await checkpoint("paused", `round-${roundNum}`);
          emitProgress("Paused", "paused", stopReason);
          return {
            missingProvider: false,
            usedNativeSearch: false,
            answerMarkdown: "Research run paused and checkpointed. Resume anytime.",
            sources,
            runId,
            status: "paused",
            rubric,
            stopReason,
            run: pausedRun,
          };
        }
        if (control.finishEarly) {
          stopReason = "Finished early by user";
          break;
        }
        if (Date.now() - startWall >= budget.maxWallClockMs) {
          stopReason = `Wall-clock budget (${Math.round(budget.maxWallClockMs / 60_000)}m) reached`;
          break;
        }
        if (sources.length >= budget.maxUniquePages) {
          stopReason = `Max unique pages (${budget.maxUniquePages}) reached`;
          break;
        }

        const isAdversarialRound =
          options.depth === "deep" &&
          roundNum >= 3 &&
          (roundNum === budget.maxRounds || rubric.every((r) => r.status === "satisfied"));
        const roundStage = isAdversarialRound
          ? "Stage 6: Adversarial Counter-Evidence"
          : `Stage 3-5: Adaptive Round ${roundNum}`;
        const roundStartIso = nowFn().toISOString();

        // Pick open/partial rubric items first
        const openItems = rubric.filter((r) => r.status !== "satisfied");
        const roundQueries: string[] = [];
        if (isAdversarialRound) {
          roundQueries.push(...generateAdversarialQueries(options.query, alreadyRunQueryKeys));
        } else {
          for (const item of openItems) {
            roundQueries.push(
              ...generateMultiAngleQueries({
                baseQuery: options.query,
                rubricItem: item,
                round: roundNum,
                alreadyRunKeys: alreadyRunQueryKeys,
                currentYear: nowFn().getFullYear(),
              }),
            );
            if (roundQueries.length >= 6) break;
          }
          // Even if rubric is empty/satisfied on early round in non-deep, run base query once
          if (roundQueries.length === 0 && roundNum === 1) {
            roundQueries.push(options.query);
            alreadyRunQueryKeys.add(normalizeQueryKey(options.query));
          }
        }

        totalQueriesRun += roundQueries.length;
        emitProgress(roundStage, "running", `Running ${roundQueries.length} queries`);

        const candidates: Array<{
          item: RawSearchResult;
          canonicalUrl: string;
          domain: string;
          score: ReturnType<typeof scoreAndClassifySource>;
          discoveredVia: "search" | "citation_chase";
          parentSourceIndex?: number;
        }> = [];
        let roundUrlsEvaluated = 0;
        let roundSpamRejected = 0;
        const domainRoundCounts = new Map<string, number>();

        // Run search queries in bounded parallel batches
        const searchBatches = await runWithConcurrency(
          roundQueries,
          budget.maxConcurrency,
          async (q) => {
            try {
              return await fetchSearch(q);
            } catch {
              return [] as ReadonlyArray<RawSearchResult>;
            }
          },
        );

        for (const batch of searchBatches) {
          for (const item of batch) {
            if (!item.url) continue;
            roundUrlsEvaluated += 1;
            const scored = scoreAndClassifySource({
              url: item.url,
              title: item.title,
              snippet: item.snippet,
            });
            if (scored.isSpam) {
              roundSpamRejected += 1;
              continue;
            }
            if (seenCanonicalUrls.has(scored.canonicalUrl)) continue;
            const countForDomain = domainRoundCounts.get(scored.domain) ?? 0;
            if (countForDomain >= 3) continue; // domain diversity cap
            domainRoundCounts.set(scored.domain, countForDomain + 1);
            seenCanonicalUrls.add(scored.canonicalUrl);
            candidates.push({
              item,
              canonicalUrl: scored.canonicalUrl,
              domain: scored.domain,
              score: scored,
              discoveredVia: "search",
            });
          }
        }

        // Drain citation-chasing queue (mandatory in deep mode)
        let roundCitationsChased = 0;
        if (options.depth === "deep" || options.depth === "standard") {
          while (citationChaseQueue.length > 0 && roundCitationsChased < 6) {
            const chased = citationChaseQueue.shift()!;
            const scored = scoreAndClassifySource({ url: chased.url, title: chased.url });
            if (scored.isSpam || seenCanonicalUrls.has(scored.canonicalUrl)) continue;
            seenCanonicalUrls.add(scored.canonicalUrl);
            roundCitationsChased += 1;
            roundUrlsEvaluated += 1;
            candidates.push({
              item: { title: chased.url, url: chased.url, snippet: "" },
              canonicalUrl: scored.canonicalUrl,
              domain: scored.domain,
              score: scored,
              discoveredVia: "citation_chase",
              parentSourceIndex: chased.parentSourceIndex,
            });
          }
        }

        // Sort highest authority first, respecting remaining page budget
        candidates.sort((a, b) => b.score.authorityScore - a.score.authorityScore);
        const remainingBudget = Math.max(0, budget.maxUniquePages - sources.length);
        const toFetch = candidates.slice(0, remainingBudget);

        let pagesFetched = 0;
        await runWithConcurrency(toFetch, budget.maxConcurrency, async (cand) => {
          if (control.cancelled || control.paused) return;
          const failCount = hostFailureCounts.get(cand.domain) ?? 0;
          if (failCount >= budget.maxFailuresPerHost) return;

          try {
            const page = await fetchFull(cand.canonicalUrl);
            const finalScore = scoreAndClassifySource({
              url: page.finalUrl,
              title: page.title,
              snippet: page.text.slice(0, 400),
              contentType: page.contentType,
            });
            if (finalScore.isSpam) {
              roundSpamRejected += 1;
              return;
            }
            const safety = inspectUntrustedWebContent(page.text);
            const warning = page.untrustedWarning ?? safety.warning;
            if (warning && !suspiciousWarning) suspiciousWarning = warning;

            const sourceIndex = sources.length + 1;
            const source: ResearchSource = {
              index: sourceIndex,
              title: page.title || cand.item.title,
              url: page.finalUrl,
              domain: extractDomain(page.finalUrl),
              snippet: page.text.slice(0, 360).replace(/\s+/g, " ").trim(),
              untrusted: true,
              ...(warning ? { warning } : {}),
              fetchedFullText: true,
              ...((page.publishedDate ?? cand.item.publishedDate)
                ? { publishedDate: page.publishedDate ?? cand.item.publishedDate }
                : {}),
              retrievedAt: nowFn().toISOString(),
              wordCount: page.wordCount,
              authorityScore: finalScore.authorityScore,
              sourceTier: finalScore.sourceTier,
              discoveredVia: cand.discoveredVia,
              ...(cand.parentSourceIndex !== undefined
                ? { parentSourceIndex: cand.parentSourceIndex }
                : {}),
              contentType: page.contentType,
              passages: [...page.passages],
              contentHash: page.contentHash,
            };
            sources.push(source);
            pagesFetched += 1;

            // Queue primary outbound links for citation chasing from secondary articles
            if (
              (finalScore.sourceTier === "secondary" || options.depth === "deep") &&
              page.outboundUrls.length > 0
            ) {
              for (const outUrl of page.outboundUrls.slice(0, 5)) {
                const outCanon = canonicalizeUrl(outUrl);
                if (!seenCanonicalUrls.has(outCanon)) {
                  citationChaseQueue.push({ url: outCanon, parentSourceIndex: sourceIndex });
                }
              }
            }
          } catch {
            hostFailureCounts.set(cand.domain, failCount + 1);
            // Fall back to search snippet only if it was a real search result with content
            if (cand.discoveredVia === "search" && cand.item.snippet.length >= 40) {
              const safety = inspectUntrustedWebContent(`${cand.item.title}\n${cand.item.snippet}`);
              if (safety.warning && !suspiciousWarning) suspiciousWarning = safety.warning;
              sources.push({
                index: sources.length + 1,
                title: cand.item.title,
                url: cand.canonicalUrl,
                domain: cand.domain,
                snippet: cand.item.snippet.slice(0, 360),
                untrusted: true,
                ...(safety.warning ? { warning: safety.warning } : {}),
                fetchedFullText: false,
                ...(cand.item.publishedDate ? { publishedDate: cand.item.publishedDate } : {}),
                retrievedAt: nowFn().toISOString(),
                wordCount: cand.item.snippet.split(/\s+/).length,
                authorityScore: cand.score.authorityScore,
                sourceTier: cand.score.sourceTier,
                discoveredVia: "search",
                contentType: "html",
                passages: [{ id: "p1", text: cand.item.snippet.slice(0, 600) }],
              });
            }
          }
        });

        spamRejected += roundSpamRejected;
        totalUrlsEvaluated += roundUrlsEvaluated;

        // Stage 5: Update rubric coverage
        rubric = updateRubricCoverage(rubric, sources, options.query);
        const satisfiedNow = rubric.filter((r) => r.status === "satisfied").length;

        rounds.push({
          round: roundNum,
          stage: roundStage,
          queriesRun: roundQueries,
          urlsEvaluated: roundUrlsEvaluated,
          urlsRejectedSpam: roundSpamRejected,
          pagesFetched,
          citationsChased: roundCitationsChased,
          notes: `Rubric coverage: ${satisfiedNow}/${rubric.length} satisfied; ${citationChaseQueue.length} chased links queued.`,
          startedAt: roundStartIso,
          completedAt: nowFn().toISOString(),
        });

        await checkpoint("running", `round-${roundNum}`);
        emitProgress(
          roundStage,
          "running",
          `${satisfiedNow}/${rubric.length} sub-questions satisfied, ${pagesFetched} pages read`,
        );

        // Stop condition: in deep mode, NEVER stop early while rubric fails or adversarial round hasn't run!
        if (isAdversarialRound) {
          stopReason = "Completed full rubric coverage and adversarial counter-evidence round";
          break;
        }
        if (
          options.depth !== "deep" &&
          satisfiedNow === rubric.length &&
          citationChaseQueue.length === 0
        ) {
          stopReason = "All rubric sub-questions satisfied";
          break;
        }
        if (roundQueries.length === 0 && toFetch.length === 0 && citationChaseQueue.length === 0) {
          stopReason = "No additional candidate queries or citations discovered";
          break;
        }
      }
    }

    // Mark any remaining unsatisfied rubric items as explicit unverified_gap
    rubric = rubric.map((r) =>
      r.status === "satisfied"
        ? r
        : {
            ...r,
            status: "unverified_gap",
            gapNote:
              stopReason ??
              `Only ${(r.supportingSourceIndices ?? []).length} source(s) found (needed ${r.minIndependentSources} independent sources).`,
          },
    );

    // Stage 6: Contradiction detection
    const contradictions = detectContradictions(sources);

    // Stage 7: Long-form Evidence-First Synthesis
    emitProgress("Stage 7: Synthesizing report", "running", "Drafting structured evidence report");
    const synthesized = options.synthesizeImpl
      ? await options.synthesizeImpl({ query: options.query, sources, rubric, contradictions })
      : synthesizeEvidenceFirstReport({
          query: options.query,
          depth: options.depth,
          provider: options.provider,
          sources,
          rubric,
          rounds,
          contradictions,
          spamRejected,
          elapsedMs: Date.now() - startWall,
          staleThresholdMonths: budget.staleThresholdMonths,
          ...(stopReason ? { stopReason } : {}),
          now: nowFn(),
        });

    // Stage 8: Independent Bulletproof Auditor + Self-Repair Loop (up to 2 loops)
    emitProgress(
      "Stage 8: Auditing claims & quotes",
      "running",
      "Running independent verification",
    );
    const repaired = repairReportWithAudit({
      markdown: synthesized.markdown,
      sources,
      claims: synthesized.claims,
      rubric,
      staleThresholdMonths: budget.staleThresholdMonths,
      spamRejected,
      maxLoops: 2,
      now: nowFn(),
    });

    const finalMarkdown = `${repaired.markdown}\n\n${formatScorecardBanner(repaired.audit.scorecard)}`;
    const completedRun = await checkpoint("completed", "done", {
      answerMarkdown: finalMarkdown,
      claims: repaired.audit.claims,
      auditIssues: repaired.audit.issues,
      scorecard: repaired.audit.scorecard,
      completedAt: nowFn().toISOString(),
    });

    emitProgress(
      "Completed",
      "completed",
      `${repaired.audit.scorecard.claimsAudited} claims audited, ${repaired.audit.scorecard.criticalDefectsOpen} critical defects`,
    );

    return {
      missingProvider: false,
      usedNativeSearch: false,
      answerMarkdown: finalMarkdown,
      sources,
      ...(suspiciousWarning ? { suspiciousWarning } : {}),
      runId,
      status: "completed",
      rubric,
      claims: repaired.audit.claims,
      auditIssues: repaired.audit.issues,
      scorecard: repaired.audit.scorecard,
      ...(stopReason ? { stopReason } : {}),
      run: completedRun,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    await checkpoint("failed", "error", { errorDetail: detail });
    emitProgress("Failed", "failed", detail);
    throw err;
  } finally {
    activeRunControls.delete(runId);
  }
}

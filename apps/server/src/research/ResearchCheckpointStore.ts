// @effect-diagnostics globalJsonInEffect:off -- Serializes structured research checkpoint columns for SQLite storage.
import type {
  ResearchAuditIssue,
  ResearchBudget,
  ResearchClaim,
  ResearchDepth,
  ResearchLocalLocator,
  ResearchPassage,
  ResearchRoundRecord,
  ResearchRubricItem,
  ResearchRunRecord,
  ResearchRunStatus,
  ResearchScope,
  ResearchScorecard,
  ResearchSource,
  ResearchSourceContentType,
  ResearchSourceDiscoveredVia,
  ResearchSourceTier,
} from "@von/contracts";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { canonicalizeUrl } from "./sourceScorer.ts";
import type { ResearchCheckpointStore } from "./deepResearchEngine.ts";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function makeSqliteResearchCheckpointStore(
  sql: SqlClient.SqlClient,
): ResearchCheckpointStore {
  const saveRun = async (run: ResearchRunRecord): Promise<void> => {
    const effect = Effect.gen(function* () {
      yield* sql`
        INSERT INTO research_runs (
          run_id, project_id, thread_id, query, depth, scope, status,
          budget_json, rubric_json, scorecard_json, answer_markdown,
          suspicious_warning, stop_reason, checkpoint_cursor, error_detail,
          started_at, updated_at, completed_at
        )
        VALUES (
          ${run.runId}, ${run.projectId}, ${run.threadId}, ${run.query}, ${run.depth}, ${run.scope}, ${run.status},
          ${JSON.stringify(run.budget)}, ${JSON.stringify(run.rubric)},
          ${run.scorecard ? JSON.stringify(run.scorecard) : null}, ${run.answerMarkdown},
          ${run.suspiciousWarning ?? null}, ${run.stopReason ?? null},
          ${run.checkpointCursor ?? null}, ${run.errorDetail ?? null},
          ${run.startedAt}, ${run.updatedAt}, ${run.completedAt ?? null}
        )
        ON CONFLICT (run_id) DO UPDATE SET
          status = excluded.status,
          rubric_json = excluded.rubric_json,
          scorecard_json = excluded.scorecard_json,
          answer_markdown = excluded.answer_markdown,
          suspicious_warning = excluded.suspicious_warning,
          stop_reason = excluded.stop_reason,
          checkpoint_cursor = excluded.checkpoint_cursor,
          error_detail = excluded.error_detail,
          updated_at = excluded.updated_at,
          completed_at = excluded.completed_at
      `;

      for (const r of run.rounds) {
        yield* sql`
          INSERT INTO research_rounds (
            run_id, round_number, stage, queries_json, urls_evaluated,
            urls_rejected_spam, pages_fetched, citations_chased, notes,
            started_at, completed_at
          )
          VALUES (
            ${run.runId}, ${r.round}, ${r.stage}, ${JSON.stringify(r.queriesRun)},
            ${r.urlsEvaluated}, ${r.urlsRejectedSpam}, ${r.pagesFetched},
            ${r.citationsChased}, ${r.notes}, ${r.startedAt}, ${r.completedAt ?? null}
          )
          ON CONFLICT (run_id, round_number) DO UPDATE SET
            stage = excluded.stage,
            queries_json = excluded.queries_json,
            urls_evaluated = excluded.urls_evaluated,
            urls_rejected_spam = excluded.urls_rejected_spam,
            pages_fetched = excluded.pages_fetched,
            citations_chased = excluded.citations_chased,
            notes = excluded.notes,
            completed_at = excluded.completed_at
        `;
      }

      for (const s of run.sources) {
        yield* sql`
          INSERT INTO research_sources (
            run_id, source_index, canonical_url, title, url, domain, snippet,
            untrusted, warning, fetched_full_text, published_date, retrieved_at,
            word_count, authority_score, source_tier, discovered_via,
            parent_source_index, content_type, content_hash, local_locator_json
          )
          VALUES (
            ${run.runId}, ${s.index}, ${canonicalizeUrl(s.url)}, ${s.title}, ${s.url},
            ${s.domain}, ${s.snippet}, ${s.untrusted ? 1 : 0}, ${s.warning ?? null},
            ${s.fetchedFullText ? 1 : 0}, ${s.publishedDate ?? null},
            ${s.retrievedAt ?? run.updatedAt}, ${s.wordCount ?? 0},
            ${s.authorityScore ?? 0.5}, ${s.sourceTier ?? "secondary"},
            ${s.discoveredVia ?? "search"}, ${s.parentSourceIndex ?? null},
            ${s.contentType ?? "html"}, ${s.contentHash ?? null},
            ${s.localLocator ? JSON.stringify(s.localLocator) : null}
          )
          ON CONFLICT (run_id, source_index) DO UPDATE SET
            title = excluded.title,
            warning = excluded.warning,
            fetched_full_text = excluded.fetched_full_text,
            word_count = excluded.word_count,
            authority_score = excluded.authority_score,
            source_tier = excluded.source_tier
        `;
        if (s.passages && s.passages.length > 0) {
          for (const p of s.passages) {
            yield* sql`
              INSERT INTO research_passages (run_id, source_index, passage_id, heading, page, text)
              VALUES (${run.runId}, ${s.index}, ${p.id}, ${p.heading ?? null}, ${p.page ?? null}, ${p.text})
              ON CONFLICT (run_id, source_index, passage_id) DO NOTHING
            `;
          }
        }
      }

      if (run.claims.length > 0) {
        yield* sql`DELETE FROM research_claims WHERE run_id = ${run.runId}`;
        for (const c of run.claims) {
          yield* sql`
            INSERT INTO research_claims (
              run_id, claim_id, section, text, claim_type, source_indices_json,
              passages_json, confidence, stale_flag, conflict_note
            )
            VALUES (
              ${run.runId}, ${c.id}, ${c.section}, ${c.text}, ${c.claimType},
              ${JSON.stringify(c.sourceIndices)}, ${JSON.stringify(c.passages)},
              ${c.confidence}, ${c.staleFlag ? 1 : 0}, ${c.conflictNote ?? null}
            )
          `;
        }
      }

      if (run.auditIssues.length > 0) {
        yield* sql`DELETE FROM research_audit_issues WHERE run_id = ${run.runId}`;
        for (const issue of run.auditIssues) {
          yield* sql`
            INSERT INTO research_audit_issues (
              run_id, issue_id, severity, kind, claim_id, detail, resolved
            )
            VALUES (
              ${run.runId}, ${issue.id}, ${issue.severity}, ${issue.kind},
              ${issue.claimId ?? null}, ${issue.detail}, ${issue.resolved ? 1 : 0}
            )
          `;
        }
      }
    });
    await Effect.runPromise(effect);
  };

  const loadRun = async (runId: string): Promise<ResearchRunRecord | null> => {
    const effect = Effect.gen(function* () {
      const rows = yield* sql<{
        readonly run_id: string;
        readonly project_id: string | null;
        readonly thread_id: string;
        readonly query: string;
        readonly depth: string;
        readonly scope: string;
        readonly status: string;
        readonly budget_json: string;
        readonly rubric_json: string;
        readonly scorecard_json: string | null;
        readonly answer_markdown: string;
        readonly suspicious_warning: string | null;
        readonly stop_reason: string | null;
        readonly checkpoint_cursor: string | null;
        readonly error_detail: string | null;
        readonly started_at: string;
        readonly updated_at: string;
        readonly completed_at: string | null;
      }>`SELECT * FROM research_runs WHERE run_id = ${runId}`.pipe(NodeSqliteClient.readOnly);

      const row = rows[0];
      if (!row) return null;

      const roundRows = yield* sql<{
        readonly round_number: number;
        readonly stage: string;
        readonly queries_json: string;
        readonly urls_evaluated: number;
        readonly urls_rejected_spam: number;
        readonly pages_fetched: number;
        readonly citations_chased: number;
        readonly notes: string;
        readonly started_at: string;
        readonly completed_at: string | null;
      }>`SELECT * FROM research_rounds WHERE run_id = ${runId} ORDER BY round_number ASC`.pipe(
        NodeSqliteClient.readOnly,
      );

      const sourceRows = yield* sql<{
        readonly source_index: number;
        readonly title: string;
        readonly url: string;
        readonly domain: string;
        readonly snippet: string;
        readonly untrusted: number;
        readonly warning: string | null;
        readonly fetched_full_text: number;
        readonly published_date: string | null;
        readonly retrieved_at: string;
        readonly word_count: number;
        readonly authority_score: number;
        readonly source_tier: string;
        readonly discovered_via: string;
        readonly parent_source_index: number | null;
        readonly content_type: string;
        readonly content_hash: string | null;
        readonly local_locator_json: string | null;
      }>`SELECT * FROM research_sources WHERE run_id = ${runId} ORDER BY source_index ASC`.pipe(
        NodeSqliteClient.readOnly,
      );

      const passageRows = yield* sql<{
        readonly source_index: number;
        readonly passage_id: string;
        readonly heading: string | null;
        readonly page: number | null;
        readonly text: string;
      }>`SELECT * FROM research_passages WHERE run_id = ${runId} ORDER BY source_index ASC, passage_id ASC`.pipe(
        NodeSqliteClient.readOnly,
      );

      const passagesBySource = new Map<number, ResearchPassage[]>();
      for (const p of passageRows) {
        const list = passagesBySource.get(p.source_index) ?? [];
        list.push({
          id: p.passage_id,
          text: p.text,
          ...(p.heading ? { heading: p.heading } : {}),
          ...(p.page !== null ? { page: p.page } : {}),
        });
        passagesBySource.set(p.source_index, list);
      }

      const claimRows = yield* sql<{
        readonly claim_id: string;
        readonly section: string;
        readonly text: string;
        readonly claim_type: string;
        readonly source_indices_json: string;
        readonly passages_json: string;
        readonly confidence: string;
        readonly stale_flag: number;
        readonly conflict_note: string | null;
      }>`SELECT * FROM research_claims WHERE run_id = ${runId}`.pipe(NodeSqliteClient.readOnly);

      const issueRows = yield* sql<{
        readonly issue_id: string;
        readonly severity: string;
        readonly kind: string;
        readonly claim_id: string | null;
        readonly detail: string;
        readonly resolved: number;
      }>`SELECT * FROM research_audit_issues WHERE run_id = ${runId}`.pipe(
        NodeSqliteClient.readOnly,
      );

      const rounds: ResearchRoundRecord[] = roundRows.map((r) => ({
        round: r.round_number,
        stage: r.stage,
        queriesRun: parseJson<string[]>(r.queries_json, []),
        urlsEvaluated: r.urls_evaluated,
        urlsRejectedSpam: r.urls_rejected_spam,
        pagesFetched: r.pages_fetched,
        citationsChased: r.citations_chased,
        notes: r.notes,
        startedAt: r.started_at,
        ...(r.completed_at ? { completedAt: r.completed_at } : {}),
      }));

      const sources: ResearchSource[] = sourceRows.map((s) => ({
        index: s.source_index,
        title: s.title,
        url: s.url,
        domain: s.domain,
        snippet: s.snippet,
        untrusted: s.untrusted !== 0,
        ...(s.warning ? { warning: s.warning } : {}),
        fetchedFullText: s.fetched_full_text !== 0,
        ...(s.published_date ? { publishedDate: s.published_date } : {}),
        retrievedAt: s.retrieved_at,
        wordCount: s.word_count,
        authorityScore: s.authority_score,
        sourceTier: s.source_tier as ResearchSourceTier,
        discoveredVia: s.discovered_via as ResearchSourceDiscoveredVia,
        ...(s.parent_source_index !== null ? { parentSourceIndex: s.parent_source_index } : {}),
        contentType: s.content_type as ResearchSourceContentType,
        ...(s.content_hash ? { contentHash: s.content_hash } : {}),
        ...(s.local_locator_json
          ? {
              localLocator: parseJson<ResearchLocalLocator>(s.local_locator_json, { filePath: "" }),
            }
          : {}),
        passages: passagesBySource.get(s.source_index) ?? [],
      }));

      const claims: ResearchClaim[] = claimRows.map((c) => ({
        id: c.claim_id,
        section: c.section,
        text: c.text,
        claimType: c.claim_type as ResearchClaim["claimType"],
        sourceIndices: parseJson<number[]>(c.source_indices_json, []),
        passages: parseJson<ResearchClaim["passages"] extends ReadonlyArray<infer U> ? U[] : never>(
          c.passages_json,
          [],
        ),
        confidence: c.confidence as ResearchClaim["confidence"],
        ...(c.stale_flag !== 0 ? { staleFlag: true } : {}),
        ...(c.conflict_note ? { conflictNote: c.conflict_note } : {}),
      }));

      const auditIssues: ResearchAuditIssue[] = issueRows.map((i) => ({
        id: i.issue_id,
        severity: i.severity as ResearchAuditIssue["severity"],
        kind: i.kind as ResearchAuditIssue["kind"],
        ...(i.claim_id ? { claimId: i.claim_id } : {}),
        detail: i.detail,
        resolved: i.resolved !== 0,
      }));

      const scorecard = row.scorecard_json
        ? parseJson<ResearchScorecard | undefined>(row.scorecard_json, undefined)
        : undefined;

      const record: ResearchRunRecord = {
        runId: row.run_id,
        projectId: row.project_id,
        threadId: row.thread_id,
        query: row.query,
        depth: row.depth as ResearchDepth,
        scope: row.scope as ResearchScope,
        status: row.status as ResearchRunStatus,
        budget: parseJson<ResearchBudget>(row.budget_json, {
          maxRounds: 8,
          maxUniquePages: 80,
          maxWallClockMs: 30 * 60_000,
          maxTokensPerRun: 600_000,
          maxFailuresPerHost: 2,
          maxConcurrency: 4,
          staleThresholdMonths: 18,
        }),
        rubric: parseJson<ResearchRubricItem[]>(row.rubric_json, []),
        rounds,
        sources,
        claims,
        auditIssues,
        ...(scorecard ? { scorecard } : {}),
        answerMarkdown: row.answer_markdown,
        ...(row.suspicious_warning ? { suspiciousWarning: row.suspicious_warning } : {}),
        ...(row.stop_reason ? { stopReason: row.stop_reason } : {}),
        ...(row.checkpoint_cursor ? { checkpointCursor: row.checkpoint_cursor } : {}),
        ...(row.error_detail ? { errorDetail: row.error_detail } : {}),
        startedAt: row.started_at,
        updatedAt: row.updated_at,
        ...(row.completed_at ? { completedAt: row.completed_at } : {}),
      };
      return record;
    });
    return Effect.runPromise(effect);
  };

  const listRuns = async (filter: {
    readonly threadId?: string;
    readonly projectId?: string;
    readonly limit?: number;
  }): Promise<ReadonlyArray<ResearchRunRecord>> => {
    const limit = Math.max(1, Math.min(filter.limit ?? 20, 100));
    const effect = Effect.gen(function* () {
      const rows = filter.threadId
        ? yield* sql<{ readonly run_id: string }>`
            SELECT run_id FROM research_runs
            WHERE thread_id = ${filter.threadId}
            ORDER BY updated_at DESC LIMIT ${limit}
          `.pipe(NodeSqliteClient.readOnly)
        : filter.projectId
          ? yield* sql<{ readonly run_id: string }>`
              SELECT run_id FROM research_runs
              WHERE project_id = ${filter.projectId}
              ORDER BY updated_at DESC LIMIT ${limit}
            `.pipe(NodeSqliteClient.readOnly)
          : yield* sql<{ readonly run_id: string }>`
              SELECT run_id FROM research_runs
              ORDER BY updated_at DESC LIMIT ${limit}
            `.pipe(NodeSqliteClient.readOnly);
      return rows;
    });
    const ids = await Effect.runPromise(effect);
    const records: ResearchRunRecord[] = [];
    for (const row of ids) {
      const loaded = await loadRun(row.run_id);
      if (loaded) records.push(loaded);
    }
    return records;
  };

  return { saveRun, loadRun, listRuns };
}

export const markInterruptedResearchRunsPaused = (sql: SqlClient.SqlClient) =>
  sql`
    UPDATE research_runs
    SET status = 'paused', stop_reason = 'Server restarted: ready to resume'
    WHERE status = 'running'
  `.pipe(Effect.asVoid, Effect.ignore);

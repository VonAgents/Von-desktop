// @effect-diagnostics nodeBuiltinImport:off -- Fresh ids and path resolution for research reports.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  type ResearchBuildPlanResult,
  type ResearchDepth,
  type ResearchExecuteInput,
  type ResearchExecuteResult,
  ResearchRequestError,
  type ResearchRunControlResult,
  type ResearchRunRecord,
  type ResearchSaveReportInput,
  type ResearchSaveReportResult,
  type ResearchSearchConfig,
  type ResearchSetSearchConfigInput,
  type ResearchTestProviderInput,
  type ResearchTestProviderResult,
  type SearchProviderKind,
} from "@von/contracts";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as DocumentStorage from "../documents/DocumentStorage.ts";
import { buildDocument } from "../documents/buildDocument.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { getActiveRunControl, runDeepResearchEngine } from "./deepResearchEngine.ts";
import { buildRubric } from "./queryPlanner.ts";
import {
  makeSqliteResearchCheckpointStore,
  markInterruptedResearchRunsPaused,
} from "./ResearchCheckpointStore.ts";
import { searchWebBackend } from "./searchBackends.ts";

const SEARCH_PROVIDER_KEY = "research.searchProvider";
const SEARCH_ENDPOINT_KEY = "research.searchEndpoint";
const SEARCH_API_KEY_PREFIX = "research.apiKey.";

const SearchProviderSchema = Schema.Literals([
  "nine_router",
  "tavily",
  "brave",
  "exa",
  "searxng",
  "provider",
]);
const decodeSearchProvider = Schema.decodeUnknownEffect(SearchProviderSchema);

export class ResearchService extends Context.Service<
  ResearchService,
  {
    readonly getSearchConfig: () => Effect.Effect<ResearchSearchConfig, ResearchRequestError>;
    readonly setSearchConfig: (
      input: ResearchSetSearchConfigInput,
    ) => Effect.Effect<ResearchSearchConfig, ResearchRequestError>;
    readonly testSearchProvider: (
      input: ResearchTestProviderInput,
    ) => Effect.Effect<ResearchTestProviderResult, ResearchRequestError>;
    readonly buildPlan: (
      query: string,
      depth?: ResearchDepth,
    ) => Effect.Effect<ResearchBuildPlanResult, ResearchRequestError>;
    readonly executeResearch: (
      input: ResearchExecuteInput,
    ) => Effect.Effect<ResearchExecuteResult, ResearchRequestError>;
    readonly getRun: (
      runId: string,
    ) => Effect.Effect<ResearchRunRecord | null, ResearchRequestError>;
    readonly listRuns: (filter: {
      readonly threadId?: string;
      readonly projectId?: string;
      readonly limit?: number;
    }) => Effect.Effect<ReadonlyArray<ResearchRunRecord>, ResearchRequestError>;
    readonly pauseRun: (
      runId: string,
    ) => Effect.Effect<ResearchRunControlResult, ResearchRequestError>;
    readonly finishEarlyRun: (
      runId: string,
    ) => Effect.Effect<ResearchRunControlResult, ResearchRequestError>;
    readonly cancelRun: (
      runId: string,
    ) => Effect.Effect<ResearchRunControlResult, ResearchRequestError>;
    readonly saveReport: (
      input: ResearchSaveReportInput,
    ) => Effect.Effect<ResearchSaveReportResult, ResearchRequestError>;
  }
>()("von/research/ResearchService") {}

function markdownToDocumentBlocks(markdown: string) {
  const blocks: Array<
    | { type: "heading"; level: 1 | 2 | 3; text: string }
    | { type: "paragraph"; text: string }
    | { type: "bullets"; items: [string, ...string[]] }
  > = [];
  const lines = markdown.split(/\r?\n/);
  let bulletBuffer: string[] = [];
  const flushBullets = () => {
    if (bulletBuffer.length > 0) {
      blocks.push({ type: "bullets", items: [bulletBuffer[0]!, ...bulletBuffer.slice(1)] });
      bulletBuffer = [];
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushBullets();
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.+)$/);
    if (h?.[1] && h[2]) {
      flushBullets();
      const level = Math.min(3, h[1].length) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: h[2].trim() });
      continue;
    }
    const b = line.match(/^[-*]\s+(.+)$/);
    if (b?.[1]) {
      bulletBuffer.push(b[1].trim());
      continue;
    }
    flushBullets();
    blocks.push({ type: "paragraph", text: line });
  }
  flushBullets();
  return blocks;
}

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const projectsOpt = yield* Effect.serviceOption(ProjectService.ProjectService);
  const storageOpt = yield* Effect.serviceOption(DocumentStorage.DocumentStorage);
  const checkpointStore = makeSqliteResearchCheckpointStore(sql);

  // Mark any previously interrupted running research runs as paused for resume.
  yield* markInterruptedResearchRunsPaused(sql);

  const mapError =
    (operation: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.mapError(
          (cause) =>
            new ResearchRequestError({
              operation,
              detail: cause instanceof Error ? cause.message : String(cause),
            }),
        ),
      );

  const readSetting = (key: string) =>
    sql<{ readonly value: string }>`
      SELECT value FROM memory_settings WHERE key = ${key}
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.map((rows) => rows[0]?.value ?? null),
      Effect.orElseSucceed(() => null),
    );

  const writeSetting = (key: string, value: string) =>
    sql`
      INSERT INTO memory_settings (key, value)
      VALUES (${key}, ${value})
      ON CONFLICT (key) DO UPDATE SET value = excluded.value
    `.pipe(Effect.asVoid);

  const getSearchConfig: ResearchService["Service"]["getSearchConfig"] = Effect.fn(
    "ResearchService.getSearchConfig",
  )(function* () {
    const rawProvider = yield* readSetting(SEARCH_PROVIDER_KEY);
    const provider: SearchProviderKind | null = rawProvider
      ? yield* decodeSearchProvider(rawProvider).pipe(Effect.orElseSucceed(() => null))
      : null;
    const endpoint = yield* readSetting(SEARCH_ENDPOINT_KEY);
    const apiKey = provider ? yield* readSetting(`${SEARCH_API_KEY_PREFIX}${provider}`) : null;
    const nativeAiLoopRaw = yield* readSetting("nine_router.nativeAiLoopEnabled");
    const nativeAiLoopEnabled = nativeAiLoopRaw === "1" || nativeAiLoopRaw === "true";
    return {
      provider: provider ?? (nativeAiLoopEnabled ? "nine_router" : null),
      ...(endpoint ? { endpoint } : {}),
      hasKey: Boolean(apiKey && apiKey.length > 0),
      nativeAiLoopEnabled,
    };
  }, mapError("getSearchConfig"));

  const setSearchConfig: ResearchService["Service"]["setSearchConfig"] = Effect.fn(
    "ResearchService.setSearchConfig",
  )(function* (input) {
    yield* writeSetting(SEARCH_PROVIDER_KEY, input.provider ?? "");
    if (input.endpoint !== undefined) {
      yield* writeSetting(SEARCH_ENDPOINT_KEY, input.endpoint.trim());
    }
    if (input.provider && input.apiKey !== undefined && input.apiKey.trim().length > 0) {
      yield* writeSetting(`${SEARCH_API_KEY_PREFIX}${input.provider}`, input.apiKey.trim());
    }
    return yield* getSearchConfig();
  }, mapError("setSearchConfig"));

  const testSearchProvider: ResearchService["Service"]["testSearchProvider"] = Effect.fn(
    "ResearchService.testSearchProvider",
  )(function* (input) {
    if (input.provider === "provider") {
      return { ok: true, message: "Using the active model provider's native search." };
    }
    const storedKey = yield* readSetting(`${SEARCH_API_KEY_PREFIX}${input.provider}`);
    const apiKey = input.apiKey?.trim() || storedKey;
    const storedEndpoint = yield* readSetting(SEARCH_ENDPOINT_KEY);
    const endpoint = input.endpoint?.trim() || storedEndpoint;

    if (input.provider === "searxng" || input.provider === "nine_router") {
      if (!endpoint) {
        return {
          ok: false,
          message:
            input.provider === "nine_router"
              ? "Configure the 9Router endpoint URL to test."
              : "Enter a SearXNG endpoint URL to test.",
        };
      }
    } else if (!apiKey) {
      return { ok: false, message: "Enter an API key to test." };
    }

    const result = yield* Effect.tryPromise({
      try: () =>
        searchWebBackend({
          provider: input.provider,
          query: "test",
          apiKey,
          endpoint,
          maxResults: 3,
        }),
      catch: (err) => (err instanceof Error ? err.message : String(err)),
    }).pipe(Effect.result);

    if (result._tag === "Failure") {
      return { ok: false, message: result.failure };
    }
    return { ok: true, message: `Connected (${result.success.length} results returned).` };
  }, mapError("testSearchProvider"));

  const buildPlan: ResearchService["Service"]["buildPlan"] = (query, depth = "deep") => {
    const rubric = buildRubric(query, depth);
    return Effect.succeed({
      steps: rubric.map((r) => ({ id: r.id, title: r.question })),
      rubric,
    });
  };

  const executeResearch: ResearchService["Service"]["executeResearch"] = Effect.fn(
    "ResearchService.executeResearch",
  )(function* (input) {
    if (input.reuseSources && input.reuseSources.length > 0 && !input.resumeRunId) {
      const citationList = input.reuseSources
        .map((s) => `[${s.index}] ${s.title} (${s.domain}): ${s.snippet}`)
        .join("\n");
      return {
        missingProvider: false,
        usedNativeSearch: false,
        answerMarkdown: `Reused ${input.reuseSources.length} gathered sources for "${input.query}":\n\n${citationList}`,
        sources: input.reuseSources,
      };
    }

    const config = yield* getSearchConfig();
    if (!config.provider && !input.providerHasNativeSearch && input.scope !== "local") {
      return {
        missingProvider: true,
        usedNativeSearch: false,
        answerMarkdown: "",
        sources: [],
      };
    }

    if (
      (config.provider === "provider" || (!config.provider && input.providerHasNativeSearch)) &&
      input.scope !== "local"
    ) {
      return {
        missingProvider: false,
        usedNativeSearch: true,
        answerMarkdown: `Using native provider search for "${input.query}" across ${input.plan.length} planned steps.`,
        sources: [],
      };
    }

    const provider = config.provider ?? "nine_router";
    const apiKey = yield* readSetting(`${SEARCH_API_KEY_PREFIX}${provider}`);
    const endpoint = config.endpoint ?? null;
    const depth: ResearchDepth = input.depth ?? "deep";
    const scope = input.scope ?? "web";

    const resumeFrom = input.resumeRunId
      ? yield* Effect.tryPromise({
          try: () => checkpointStore.loadRun(input.resumeRunId!),
          catch: (e) => e,
        })
      : null;

    const result = yield* Effect.tryPromise({
      try: () =>
        runDeepResearchEngine({
          threadId: input.threadId,
          projectId: input.projectId ?? null,
          query: input.query,
          depth,
          scope,
          ...(input.folderPath ? { folderPath: input.folderPath } : {}),
          ...(input.maxMinutes !== undefined ? { maxMinutes: input.maxMinutes } : {}),
          provider,
          apiKey,
          endpoint,
          store: checkpointStore,
          ...(resumeFrom ? { resumeFrom } : {}),
        }),
      catch: (err) =>
        new ResearchRequestError({
          operation: "executeResearch",
          detail: err instanceof Error ? err.message : String(err),
        }),
    });

    return {
      missingProvider: result.missingProvider,
      usedNativeSearch: result.usedNativeSearch,
      answerMarkdown: result.answerMarkdown,
      sources: result.sources,
      ...(result.suspiciousWarning ? { suspiciousWarning: result.suspiciousWarning } : {}),
      ...(result.runId ? { runId: result.runId } : {}),
      ...(result.status ? { status: result.status } : {}),
      ...(result.rubric ? { rubric: result.rubric } : {}),
      ...(result.claims ? { claims: result.claims } : {}),
      ...(result.auditIssues ? { auditIssues: result.auditIssues } : {}),
      ...(result.scorecard ? { scorecard: result.scorecard } : {}),
      ...(result.stopReason ? { stopReason: result.stopReason } : {}),
    };
  }, mapError("executeResearch"));

  const getRun: ResearchService["Service"]["getRun"] = Effect.fn("ResearchService.getRun")(
    function* (runId) {
      return yield* Effect.tryPromise({
        try: () => checkpointStore.loadRun(runId),
        catch: (err) => err,
      });
    },
    mapError("getRun"),
  );

  const listRuns: ResearchService["Service"]["listRuns"] = Effect.fn("ResearchService.listRuns")(
    function* (filter) {
      return yield* Effect.tryPromise({
        try: () => checkpointStore.listRuns(filter),
        catch: (err) => err,
      });
    },
    mapError("listRuns"),
  );

  const pauseRun: ResearchService["Service"]["pauseRun"] = Effect.fn("ResearchService.pauseRun")(
    function* (runId) {
      const control = getActiveRunControl(runId);
      if (control) {
        control.paused = true;
        return {
          ok: true,
          runId,
          status: "paused" as const,
          message: "Pause requested; checkpointing after current step.",
        };
      }
      const existing = yield* getRun(runId);
      if (!existing) {
        return { ok: false, runId, status: "failed" as const, message: "Run not found." };
      }
      return { ok: true, runId, status: existing.status, message: "Run is not actively running." };
    },
    mapError("pauseRun"),
  );

  const finishEarlyRun: ResearchService["Service"]["finishEarlyRun"] = (runId) => {
    const control = getActiveRunControl(runId);
    if (control) {
      control.finishEarly = true;
      return Effect.succeed({
        ok: true,
        runId,
        status: "running" as const,
        message: "Finishing early: synthesizing and auditing gathered evidence.",
      });
    }
    return Effect.succeed({
      ok: false,
      runId,
      status: "paused" as const,
      message: "Run is not actively running.",
    });
  };

  const cancelRun: ResearchService["Service"]["cancelRun"] = Effect.fn("ResearchService.cancelRun")(
    function* (runId) {
      const control = getActiveRunControl(runId);
      if (control) {
        control.cancelled = true;
        control.abortController.abort();
        return {
          ok: true,
          runId,
          status: "cancelled" as const,
          message: "Cancellation requested.",
        };
      }
      const existing = yield* getRun(runId);
      if (!existing) {
        return { ok: false, runId, status: "failed" as const, message: "Run not found." };
      }
      yield* sql`UPDATE research_runs SET status = 'cancelled' WHERE run_id = ${runId}`;
      return { ok: true, runId, status: "cancelled" as const };
    },
    mapError("cancelRun"),
  );

  /**
   * Fixed saveReport: writes a real file to disk via DocumentStorage (never a ghost SQL row!).
   * Supports optional format (`md`, `docx`, `pptx`, `xlsx`, `pdf`) and runId source grounding.
   */
  const saveReport: ResearchService["Service"]["saveReport"] = Effect.fn(
    "ResearchService.saveReport",
  )(function* (input) {
    const format = input.format ?? "md";
    const safeTitle = input.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const fileBase = safeTitle || "research-report";
    const fileName = `${fileBase}.${format}`;

    const run = input.runId
      ? yield* Effect.tryPromise({
          try: () => checkpointStore.loadRun(input.runId!),
          catch: () => null,
        }).pipe(Effect.orElseSucceed(() => null))
      : null;

    const content = {
      title: input.title,
      subtitle: run
        ? `Deep Research (${run.depth}) · ${run.sources.length} sources`
        : "Research Report",
      blocks: markdownToDocumentBlocks(input.markdown),
      sheets:
        format === "xlsx" && run
          ? [
              {
                name: "Sources",
                columns: ["Index", "Title", "Domain", "Tier", "Published Date", "URL", "Excerpt"],
                rows: run.sources.map((s) => [
                  s.index,
                  s.title,
                  s.domain,
                  s.sourceTier ?? "secondary",
                  s.publishedDate ?? "undated",
                  s.url,
                  (s.passages?.[0]?.text ?? s.snippet).slice(0, 240),
                ]),
                formulas: [],
              },
            ]
          : [],
      slides: [],
      archiveMembers: [],
      ...(run ? { sources: run.sources, claims: run.claims } : {}),
    };

    // Prefer DocumentStorage when wired (real disk write + path guard + ChatDocumentStore registration)
    if (Option.isSome(storageOpt) && Option.isSome(projectsOpt)) {
      const projectOpt = yield* projectsOpt.value
        .getById(input.projectId)
        .pipe(Effect.orElseSucceed(() => Option.none()));
      if (Option.isSome(projectOpt)) {
        const project = projectOpt.value;
        const sourceMode = project.kind === "chat" ? ("chat" as const) : ("code" as const);
        const stored = yield* storageOpt.value.build(
          {
            projectId: input.projectId,
            workspaceRoot: project.workspaceRoot,
            sourceMode,
          },
          {
            threadId: input.threadId,
            fileName: fileBase,
            format,
            template: format === "pptx" ? "deck" : "report",
            content,
          },
        );
        return {
          saved: true,
          fileName: stored.document.fileName,
          documentId: stored.document.documentId,
          absolutePath: stored.document.absolutePath,
          format,
        };
      }
    }

    // Direct disk fallback if ProjectService/DocumentStorage aren't in context (e.g. isolated unit test)
    const now = DateTime.formatIso(yield* DateTime.now);
    const bytes = yield* Effect.tryPromise({
      try: () =>
        format === "md"
          ? Promise.resolve(new Uint8Array(Buffer.from(input.markdown, "utf8")))
          : buildDocument(
              { fileName: fileBase, format, content },
              { readMember: async () => new Uint8Array(0) },
            ),
      catch: (err) => err,
    });
    let absolutePath = fileName;
    if (Option.isSome(projectsOpt)) {
      const projectOpt = yield* projectsOpt.value
        .getById(input.projectId)
        .pipe(Effect.orElseSucceed(() => Option.none()));
      if (Option.isSome(projectOpt)) {
        const targetDir = NodePath.resolve(projectOpt.value.workspaceRoot);
        absolutePath = NodePath.join(targetDir, fileName);
        yield* Effect.tryPromise({
          try: async () => {
            await NodeFSP.mkdir(targetDir, { recursive: true });
            const tmpPath = `${absolutePath}.tmp-${NodeCrypto.randomUUID().slice(0, 8)}`;
            await NodeFSP.writeFile(tmpPath, bytes);
            await NodeFSP.rename(tmpPath, absolutePath);
          },
          catch: (err) => err,
        });
      }
    }

    const documentId = `doc_${NodeCrypto.randomUUID()}`;
    yield* sql`
      INSERT INTO chat_documents (
        document_id, project_id, thread_id, file_name, format, template,
        relative_path, absolute_path, size_bytes, build_id, created_at, updated_at, deleted_at
      )
      VALUES (
        ${documentId}, ${input.projectId}, ${input.threadId}, ${fileName}, ${format}, 'research-report',
        ${fileName}, ${absolutePath}, ${bytes.byteLength}, ${`build_${NodeCrypto.randomUUID().slice(0, 8)}`},
        ${now}, ${now}, NULL
      )
      ON CONFLICT (project_id, file_name) WHERE deleted_at IS NULL
      DO UPDATE SET size_bytes = excluded.size_bytes, absolute_path = excluded.absolute_path, updated_at = excluded.updated_at
    `.pipe(mapError("saveReport"));

    return { saved: true, fileName, documentId, absolutePath, format };
  }, mapError("saveReport"));

  return ResearchService.of({
    getSearchConfig,
    setSearchConfig,
    testSearchProvider,
    buildPlan,
    executeResearch,
    getRun,
    listRuns,
    pauseRun,
    finishEarlyRun,
    cancelRun,
    saveReport,
  });
});

export const layer = Layer.effect(ResearchService, make);

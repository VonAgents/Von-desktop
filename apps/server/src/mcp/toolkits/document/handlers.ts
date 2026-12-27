// @effect-diagnostics nodeBuiltinImport:off globalJsonInEffect:off -- Reads document bytes and serializes tool outline/search JSON results.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { OrchestratorMcpFailure } from "@von/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { ChatDocumentStore } from "../../../documents/ChatDocumentStore.ts";
import * as DocumentStorage from "../../../documents/DocumentStorage.ts";
import * as OfficeEditService from "../../../documents/OfficeEditService.ts";
import { assertPathWithinRoot } from "../../../documents/officeSecurity.ts";
import { inspectDocx } from "../../../documents/patchDocx.ts";
import { inspectPptx } from "../../../documents/patchPptx.ts";
import { inspectXlsx } from "../../../documents/patchXlsx.ts";
import { verifySpreadsheet } from "../../../documents/spreadsheetVerify.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ResearchService from "../../../research/ResearchService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller, unavailable } from "../../threadAccess.ts";
import { DocumentToolkit } from "./tools.ts";

const resolveCallerRoot = Effect.fn("DocumentToolkit.resolveCallerRoot")(function* () {
  const context = yield* loadCaller();
  const caller = context.caller;
  if (caller === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "This document tool requires an active chat or project thread.",
    });
  }
  const projects = yield* ProjectService.ProjectService;
  const project = yield* projects.getById(caller.projectId).pipe(Effect.mapError(unavailable));
  if (Option.isNone(project)) {
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message: "The project or notebook was not found.",
    });
  }
  return { caller, project: project.value };
});

const handlers = {
  create_document: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, project } = yield* resolveCallerRoot();
      const store = yield* ChatDocumentStore;
      const kind = yield* store.projectKind(caller.projectId).pipe(Effect.mapError(unavailable));
      const isChatThread =
        caller.workspaceMode === "chat" || Option.getOrElse(kind, () => "code" as const) === "chat";
      const sourceMode = isChatThread ? ("chat" as const) : ("code" as const);
      if (!isChatThread && input.format === "md") {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message:
            "Markdown files in code projects should be written directly to the repository instead of via create_document.",
        });
      }
      const storage = yield* DocumentStorage.DocumentStorage;
      const stored = yield* storage
        .build(
          {
            projectId: caller.projectId,
            workspaceRoot: project.workspaceRoot,
            sourceMode,
          },
          { ...input, threadId: caller.id },
        )
        .pipe(
          Effect.mapError((error) =>
            error.code === "invalid_content" || error.code === "path_outside_notebook"
              ? new OrchestratorMcpFailure({ code: "invalid_request", message: error.message })
              : new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message }),
          ),
        );
      return {
        event: stored.rebuilt ? ("document_rebuilt" as const) : ("document_created" as const),
        document: stored.document,
      };
    }),
  ),

  inspect_document: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { project } = yield* resolveCallerRoot();
      return yield* Effect.tryPromise({
        try: async () => {
          const safePath = await assertPathWithinRoot(project.workspaceRoot, input.filePath);
          const ext = NodePath.extname(safePath).toLowerCase();
          const bytes = new Uint8Array(await NodeFSP.readFile(safePath));
          if (ext === ".docx") {
            return { format: "docx", outlineJson: JSON.stringify(await inspectDocx(bytes)) };
          }
          if (ext === ".xlsx") {
            return { format: "xlsx", outlineJson: JSON.stringify(await inspectXlsx(bytes)) };
          }
          if (ext === ".pptx") {
            return { format: "pptx", outlineJson: JSON.stringify(await inspectPptx(bytes)) };
          }
          throw new Error(`Unsupported Office format for inspect_document: ${ext}`);
        },
        catch: (err) =>
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: err instanceof Error ? err.message : String(err),
          }),
      });
    }),
  ),

  edit_document: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { project } = yield* resolveCallerRoot();
      const office = yield* OfficeEditService.OfficeEditService;
      const res = yield* office
        .editDocumentOps({
          allowedRoot: project.workspaceRoot,
          filePath: input.filePath,
          ...(input.trackChanges !== undefined ? { trackChanges: input.trackChanges } : {}),
          ...(input.docxOps ? { docxOps: input.docxOps } : {}),
          ...(input.xlsxOps ? { xlsxOps: input.xlsxOps } : {}),
          ...(input.pptxOps ? { pptxOps: input.pptxOps } : {}),
          ...(input.summary ? { summary: input.summary } : {}),
        })
        .pipe(
          Effect.mapError(
            (err) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: err.message }),
          ),
        );
      return {
        ok: res.ok,
        filePath: res.filePath,
        revisionId: res.revisionId,
        contentHash: res.contentHash,
        summary: res.summary,
        warnings: [...res.warnings],
        ...(res.verification ? { verification: res.verification } : {}),
      };
    }),
  ),

  verify_spreadsheet: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { project } = yield* resolveCallerRoot();
      return yield* Effect.tryPromise({
        try: async () => {
          const safePath = await assertPathWithinRoot(project.workspaceRoot, input.filePath);
          const bytes = new Uint8Array(await NodeFSP.readFile(safePath));
          const result = await verifySpreadsheet(bytes, { writeCachedValues: false });
          return result.verification;
        },
        catch: (err) =>
          new OrchestratorMcpFailure({
            code: "orchestration_error",
            message: err instanceof Error ? err.message : String(err),
          }),
      });
    }),
  ),

  restore_document_revision: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* resolveCallerRoot();
      const office = yield* OfficeEditService.OfficeEditService;
      return yield* office
        .restoreRevision({ projectId: caller.projectId, revisionId: input.revisionId })
        .pipe(
          Effect.mapError(
            (err) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: err.message }),
          ),
        );
    }),
  ),

  research_to_document: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller } = yield* resolveCallerRoot();
      const research = yield* ResearchService.ResearchService;
      const run = yield* research
        .getRun(input.researchRunId)
        .pipe(
          Effect.mapError(
            (err) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: err.message }),
          ),
        );
      if (!run) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: `Research run ${input.researchRunId} not found.`,
        });
      }
      const saved = yield* research
        .saveReport({
          projectId: caller.projectId,
          threadId: caller.id,
          title: input.title ?? input.fileName,
          markdown: run.answerMarkdown,
          runId: run.runId,
          format: input.format,
          ...(input.brandTemplateId ? { brandTemplateId: input.brandTemplateId } : {}),
        })
        .pipe(
          Effect.mapError(
            (err) =>
              new OrchestratorMcpFailure({ code: "orchestration_error", message: err.message }),
          ),
        );
      return {
        saved: saved.saved,
        fileName: saved.fileName,
        ...(saved.absolutePath ? { absolutePath: saved.absolutePath } : {}),
        ...(saved.format ? { format: saved.format } : {}),
      };
    }),
  ),

  query_folder_documents: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { project } = yield* resolveCallerRoot();
      const office = yield* OfficeEditService.OfficeEditService;
      return yield* Effect.tryPromise({
        try: async () => {
          const safeRoot = await assertPathWithinRoot(project.workspaceRoot, input.folderPath);
          const result = await office.folderIndex.queryFolder({
            folderPath: safeRoot,
            query: input.query,
            ...(input.limit !== undefined ? { limit: input.limit } : {}),
            ...(input.fileExtensions ? { fileExtensions: input.fileExtensions } : {}),
          });
          return { resultsJson: JSON.stringify(result) };
        },
        catch: (err) =>
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: err instanceof Error ? err.message : String(err),
          }),
      });
    }),
  ),

  read_document_locator: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const office = yield* OfficeEditService.OfficeEditService;
      return yield* Effect.tryPromise({
        try: () =>
          office.folderIndex.readDocumentLocator({
            rootFolder: input.rootFolder,
            filePath: input.filePath,
            locator: input.locator,
          }),
        catch: (err) =>
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: err instanceof Error ? err.message : String(err),
          }),
      });
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof DocumentToolkit.tools>;

export const layer = McpToolAccess.toLayer(DocumentToolkit, {
  create_document: handlers.create_document,
  inspect_document: handlers.inspect_document,
  edit_document: handlers.edit_document,
  verify_spreadsheet: handlers.verify_spreadsheet,
  restore_document_revision: handlers.restore_document_revision,
  research_to_document: handlers.research_to_document,
  query_folder_documents: handlers.query_folder_documents,
  read_document_locator: handlers.read_document_locator,
});

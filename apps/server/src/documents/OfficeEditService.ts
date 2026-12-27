// @effect-diagnostics nodeBuiltinImport:off unknownInEffectCatch:off anyUnknownInErrorContext:off effectTryWithoutCatch:off -- Wraps plain async Office patcher helpers whose errors are mapped at RPC boundaries.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  type DocxEditOp,
  type DocxRedline,
  type OfficeApplyRedlineActionInput,
  type OfficeApplyRedlineActionResult,
  type OfficeEditSelectionInput,
  type OfficeEditSelectionResult,
  type OfficeFileHashInput,
  type OfficeFileHashResult,
  type OfficeListRedlinesInput,
  type OfficeListRevisionsInput,
  OfficeRequestError,
  type OfficeRestoreRevisionInput,
  type OfficeRestoreRevisionResult,
  type OfficeRevision,
  type OfficeSaveBytesInput,
  type OfficeSaveBytesResult,
  type PptxEditOp,
  type ProjectId,
  type XlsxEditOp,
} from "@von/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { makeFolderDocumentIndex, type FolderDocumentIndexApi } from "./FolderDocumentIndex.ts";
import { makeOfficeRevisionStore } from "./OfficeRevisionStore.ts";
import {
  assertPathWithinRoot,
  atomicWriteFile,
  MAX_OFFICE_FILE_BYTES,
  sha256Hex,
} from "./officeSecurity.ts";
import { applyDocxRedlineAction, listDocxRedlines, patchDocx } from "./patchDocx.ts";
import { patchPptx } from "./patchPptx.ts";
import { patchXlsx } from "./patchXlsx.ts";
import { verifySpreadsheet } from "./spreadsheetVerify.ts";

export class OfficeEditService extends Context.Service<
  OfficeEditService,
  {
    readonly saveBytes: (
      input: OfficeSaveBytesInput,
    ) => Effect.Effect<OfficeSaveBytesResult, OfficeRequestError>;
    readonly fileHash: (
      input: OfficeFileHashInput,
    ) => Effect.Effect<OfficeFileHashResult, OfficeRequestError>;
    readonly listRevisions: (
      input: OfficeListRevisionsInput,
    ) => Effect.Effect<ReadonlyArray<OfficeRevision>, OfficeRequestError>;
    readonly restoreRevision: (
      input: OfficeRestoreRevisionInput,
    ) => Effect.Effect<OfficeRestoreRevisionResult, OfficeRequestError>;
    readonly listRedlines: (
      input: OfficeListRedlinesInput,
    ) => Effect.Effect<ReadonlyArray<DocxRedline>, OfficeRequestError>;
    readonly applyRedlineAction: (
      input: OfficeApplyRedlineActionInput,
    ) => Effect.Effect<OfficeApplyRedlineActionResult, OfficeRequestError>;
    readonly editSelection: (
      input: OfficeEditSelectionInput,
    ) => Effect.Effect<OfficeEditSelectionResult, OfficeRequestError>;
    readonly editDocumentOps: (params: {
      readonly allowedRoot: string;
      readonly filePath: string;
      readonly trackChanges?: boolean;
      readonly docxOps?: ReadonlyArray<DocxEditOp>;
      readonly xlsxOps?: ReadonlyArray<XlsxEditOp>;
      readonly pptxOps?: ReadonlyArray<PptxEditOp>;
      readonly summary?: string;
    }) => Effect.Effect<
      {
        readonly ok: boolean;
        readonly filePath: string;
        readonly revisionId: string;
        readonly contentHash: string;
        readonly summary: string;
        readonly warnings: ReadonlyArray<string>;
        readonly redlines?: ReadonlyArray<DocxRedline>;
        readonly changes?: Awaited<ReturnType<typeof patchXlsx>>["changes"];
        readonly verification?: Awaited<ReturnType<typeof patchXlsx>>["verification"];
      },
      OfficeRequestError
    >;
    readonly folderIndex: FolderDocumentIndexApi;
  }
>()("von/documents/OfficeEditService") {}

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const config = yield* ServerConfig.ServerConfig;
  const projectsOpt = yield* Effect.serviceOption(ProjectService.ProjectService);
  const revisionStore = makeOfficeRevisionStore(sql, config.stateDir);
  const folderIndex = makeFolderDocumentIndex(sql);

  const mapError =
    (operation: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.mapError(
          (cause) =>
            new OfficeRequestError({
              operation,
              detail: cause instanceof Error ? cause.message : String(cause),
            }),
        ),
      );

  const resolveAllowedRoot = Effect.fn("OfficeEditService.resolveAllowedRoot")(function* (
    projectId: ProjectId | undefined,
  ) {
    if (!projectId || Option.isNone(projectsOpt)) return undefined;
    const proj = yield* projectsOpt.value
      .getById(projectId)
      .pipe(Effect.orElseSucceed(() => Option.none()));
    return Option.isSome(proj) ? proj.value.workspaceRoot : undefined;
  });

  const resolveSafeFile = Effect.fn("OfficeEditService.resolveSafeFile")(function* (
    projectId: ProjectId | undefined,
    filePath: string,
  ) {
    const root = yield* resolveAllowedRoot(projectId);
    if (root) {
      return yield* Effect.tryPromise({
        try: () => assertPathWithinRoot(root, filePath),
        catch: (e) =>
          new OfficeRequestError({
            operation: "resolveSafeFile",
            detail: e instanceof Error ? e.message : String(e),
          }),
      });
    }
    return NodePath.resolve(filePath);
  });

  const saveBytes: OfficeEditService["Service"]["saveBytes"] = Effect.fn(
    "OfficeEditService.saveBytes",
  )(function* (input) {
    const targetPath = yield* resolveSafeFile(input.projectId, input.filePath);
    const nextBytes = new Uint8Array(Buffer.from(input.bytesBase64, "base64"));
    if (nextBytes.byteLength > MAX_OFFICE_FILE_BYTES) {
      return {
        saved: false,
        message: "File exceeds the 50 MB size limit.",
      };
    }

    // External-modification guard: compare SHA-256 hash against expectedHash before overwriting
    const existingBytes = yield* Effect.tryPromise({
      try: async () => new Uint8Array(await NodeFSP.readFile(targetPath)),
      catch: (e) =>
        new OfficeRequestError({
          operation: "saveBytes",
          detail: e instanceof Error ? e.message : String(e),
        }),
    }).pipe(Effect.orElseSucceed(() => null as Uint8Array | null));
    if (existingBytes && input.expectedHash) {
      const currentHash = sha256Hex(existingBytes);
      if (currentHash !== input.expectedHash) {
        return {
          saved: false,
          conflict: true,
          contentHash: currentHash,
          sizeBytes: existingBytes.byteLength,
          message:
            "This file was modified externally (e.g. in Word or Excel). Reload before saving to avoid overwriting external changes.",
        };
      }
    }

    // Create pre-edit revision backup when overwriting an existing file
    let revisionId: string | undefined;
    if (existingBytes) {
      const rev = yield* Effect.tryPromise({
        try: () =>
          revisionStore.backupBeforeEdit(
            targetPath,
            input.summary ?? "Saved from Von inline editor",
            existingBytes,
          ),
        catch: (e) => e,
      });
      revisionId = rev.revisionId;
    }

    // For .xlsx files, verify formulas & cache values before writing
    const ext = NodePath.extname(targetPath).toLowerCase();
    let finalBytes: Uint8Array = nextBytes;
    let verification;
    if (ext === ".xlsx") {
      const check = yield* Effect.tryPromise({
        try: () => verifySpreadsheet(nextBytes, { writeCachedValues: true }),
        catch: (e) => e,
      });
      finalBytes = check.cachedBytes;
      verification = check.verification;
    }

    const bytes = new Uint8Array(finalBytes.byteLength);
    bytes.set(finalBytes);
    const writeRes = yield* Effect.tryPromise({
      try: () => atomicWriteFile(targetPath, bytes),
      catch: (e) => e,
    });
    if (!writeRes.ok) {
      return {
        saved: false,
        ...(writeRes.locked ? { locked: true } : {}),
        ...(writeRes.message ? { message: writeRes.message } : {}),
        ...(revisionId ? { revisionId } : {}),
      };
    }

    return {
      saved: true,
      contentHash: sha256Hex(finalBytes),
      sizeBytes: finalBytes.byteLength,
      ...(revisionId ? { revisionId } : {}),
      ...(verification ? { verification } : {}),
    };
  }, mapError("saveBytes"));

  const fileHash: OfficeEditService["Service"]["fileHash"] = Effect.fn(
    "OfficeEditService.fileHash",
  )(function* (input) {
    const targetPath = yield* resolveSafeFile(input.projectId, input.filePath);
    const stat = yield* Effect.tryPromise({
      try: () => NodeFSP.stat(targetPath),
      catch: (e) =>
        new OfficeRequestError({
          operation: "fileHash",
          detail: e instanceof Error ? e.message : String(e),
        }),
    }).pipe(Effect.orElseSucceed(() => null));
    if (!stat || !stat.isFile()) {
      return { exists: false };
    }
    const bytes = yield* Effect.tryPromise({
      try: async () => new Uint8Array(await NodeFSP.readFile(targetPath)),
      catch: (e) => e,
    });
    let verification;
    if (
      NodePath.extname(targetPath).toLowerCase() === ".xlsx" &&
      bytes.byteLength <= 10 * 1024 * 1024
    ) {
      const check = yield* Effect.tryPromise({
        try: () => verifySpreadsheet(bytes, { writeCachedValues: false }),
        catch: (e) => e,
      }).pipe(Effect.orElseSucceed(() => null));
      if (check) verification = check.verification;
    }
    return {
      exists: true,
      contentHash: sha256Hex(bytes),
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      ...(verification ? { verification } : {}),
    };
  }, mapError("fileHash"));

  const listRevisions: OfficeEditService["Service"]["listRevisions"] = Effect.fn(
    "OfficeEditService.listRevisions",
  )(function* (input) {
    const targetPath = yield* resolveSafeFile(input.projectId, input.filePath);
    return yield* Effect.tryPromise(() => revisionStore.listRevisions(targetPath));
  }, mapError("listRevisions"));

  const restoreRevision: OfficeEditService["Service"]["restoreRevision"] = Effect.fn(
    "OfficeEditService.restoreRevision",
  )(function* (input) {
    const root = yield* resolveAllowedRoot(input.projectId);
    return yield* Effect.tryPromise(() => revisionStore.restoreRevision(input.revisionId, root));
  }, mapError("restoreRevision"));

  const listRedlines: OfficeEditService["Service"]["listRedlines"] = Effect.fn(
    "OfficeEditService.listRedlines",
  )(function* (input) {
    const targetPath = yield* resolveSafeFile(input.projectId, input.filePath);
    if (NodePath.extname(targetPath).toLowerCase() !== ".docx") return [];
    const bytes = yield* Effect.tryPromise(
      async () => new Uint8Array(await NodeFSP.readFile(targetPath)),
    );
    return yield* Effect.tryPromise(() => listDocxRedlines(bytes));
  }, mapError("listRedlines"));

  const applyRedlineAction: OfficeEditService["Service"]["applyRedlineAction"] = Effect.fn(
    "OfficeEditService.applyRedlineAction",
  )(function* (input) {
    const targetPath = yield* resolveSafeFile(input.projectId, input.filePath);
    const original = yield* Effect.tryPromise(
      async () => new Uint8Array(await NodeFSP.readFile(targetPath)),
    );
    const rev = yield* Effect.tryPromise(() =>
      revisionStore.backupBeforeEdit(
        targetPath,
        `Before ${input.action} redline (${input.redlineId})`,
        original,
      ),
    );
    const updated = yield* Effect.tryPromise(() =>
      applyDocxRedlineAction(original, input.action, input.redlineId),
    );
    const writeRes = yield* Effect.tryPromise(() => atomicWriteFile(targetPath, updated.bytes));
    if (!writeRes.ok) {
      return yield* new OfficeRequestError({
        operation: "applyRedlineAction",
        detail: writeRes.message ?? "Failed to write file.",
      });
    }
    return {
      ok: true,
      appliedCount: updated.appliedCount,
      remainingRedlines: updated.remainingRedlines,
      revisionId: rev.revisionId,
      contentHash: sha256Hex(updated.bytes),
    };
  }, mapError("applyRedlineAction"));

  const editDocumentOps: OfficeEditService["Service"]["editDocumentOps"] = Effect.fn(
    "OfficeEditService.editDocumentOps",
  )(function* (params) {
    const targetPath = yield* Effect.tryPromise(() =>
      assertPathWithinRoot(params.allowedRoot, params.filePath),
    );
    const ext = NodePath.extname(targetPath).toLowerCase();
    const original = yield* Effect.tryPromise(
      async () => new Uint8Array(await NodeFSP.readFile(targetPath)),
    );
    const rev = yield* Effect.tryPromise(() =>
      revisionStore.backupBeforeEdit(
        targetPath,
        params.summary ?? `Edited ${NodePath.basename(targetPath)}`,
        original,
      ),
    );

    if (ext === ".docx" && params.docxOps && params.docxOps.length > 0) {
      const res = yield* Effect.tryPromise(() =>
        patchDocx(original, params.docxOps!, {
          trackChanges: params.trackChanges ?? false,
          author: "Von",
        }),
      );
      const writeRes = yield* Effect.tryPromise(() => atomicWriteFile(targetPath, res.bytes));
      if (!writeRes.ok) {
        return yield* new OfficeRequestError({
          operation: "editDocumentOps",
          detail: writeRes.message ?? "Failed to write DOCX.",
        });
      }
      return {
        ok: true,
        filePath: targetPath,
        revisionId: rev.revisionId,
        contentHash: sha256Hex(res.bytes),
        summary: `Applied ${res.replacements} edit(s) to ${NodePath.basename(targetPath)}.`,
        warnings: res.warnings,
        redlines: res.redlines,
      };
    }

    if (ext === ".xlsx" && params.xlsxOps && params.xlsxOps.length > 0) {
      const res = yield* Effect.tryPromise(() => patchXlsx(original, params.xlsxOps!));
      const writeRes = yield* Effect.tryPromise(() => atomicWriteFile(targetPath, res.bytes));
      if (!writeRes.ok) {
        return yield* new OfficeRequestError({
          operation: "editDocumentOps",
          detail: writeRes.message ?? "Failed to write XLSX.",
        });
      }
      return {
        ok: true,
        filePath: targetPath,
        revisionId: rev.revisionId,
        contentHash: sha256Hex(res.bytes),
        summary: `Applied ${res.totalChanges} cell change(s) to ${NodePath.basename(targetPath)}.`,
        warnings: res.warnings,
        changes: res.changes,
        verification: res.verification,
      };
    }

    if (ext === ".pptx" && params.pptxOps && params.pptxOps.length > 0) {
      const res = yield* Effect.tryPromise(() => patchPptx(original, params.pptxOps!));
      const writeRes = yield* Effect.tryPromise(() => atomicWriteFile(targetPath, res.bytes));
      if (!writeRes.ok) {
        return yield* new OfficeRequestError({
          operation: "editDocumentOps",
          detail: writeRes.message ?? "Failed to write PPTX.",
        });
      }
      return {
        ok: true,
        filePath: targetPath,
        revisionId: rev.revisionId,
        contentHash: sha256Hex(res.bytes),
        summary: `Applied ${res.changesApplied} edit(s) to ${NodePath.basename(targetPath)}.`,
        warnings: res.warnings,
      };
    }

    return yield* new OfficeRequestError({
      operation: "editDocumentOps",
      detail: `No matching edit operations provided for extension "${ext}".`,
    });
  }, mapError("editDocumentOps"));

  const editSelection: OfficeEditService["Service"]["editSelection"] = Effect.fn(
    "OfficeEditService.editSelection",
  )(function* (input) {
    const targetPath = yield* resolveSafeFile(input.projectId, input.filePath);
    const original = yield* Effect.tryPromise(
      async () => new Uint8Array(await NodeFSP.readFile(targetPath)),
    );
    const rev = yield* Effect.tryPromise(() =>
      revisionStore.backupBeforeEdit(
        targetPath,
        `Inline AI edit: ${input.instruction.slice(0, 60)}`,
        original,
      ),
    );

    const instr = input.instruction.trim();
    const applyLocalTransform = (text: string): string => {
      if (/shorten|tighten|concise/i.test(instr)) {
        const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
        return sentences.slice(0, Math.max(1, Math.ceil(sentences.length * 0.6))).join(" ");
      }
      if (/upper|caps/i.test(instr)) return text.toUpperCase();
      if (/formal/i.test(instr)) {
        return text
          .replace(/\bcan't\b/gi, "cannot")
          .replace(/\bdon't\b/gi, "do not")
          .replace(/\bwon't\b/gi, "will not")
          .replace(/\bit's\b/gi, "it is");
      }
      return text;
    };

    const proposed = applyLocalTransform(input.selectionText);

    if (
      input.format === "docx" &&
      input.selectionText.trim().length > 0 &&
      proposed !== input.selectionText
    ) {
      const res = yield* Effect.tryPromise(() =>
        patchDocx(
          original,
          [{ op: "replace_text", search: input.selectionText.trim(), replace: proposed.trim() }],
          { trackChanges: input.trackChanges ?? true, author: "Von" },
        ),
      );
      yield* Effect.tryPromise(() => atomicWriteFile(targetPath, res.bytes));
      return {
        ok: true,
        summary:
          input.trackChanges !== false
            ? `Proposed Track Changes edit (${res.redlines.length} redlines).`
            : `Updated selection (${res.replacements} replacement).`,
        proposedText: proposed,
        revisionId: rev.revisionId,
        contentHash: sha256Hex(res.bytes),
        redlines: res.redlines,
      };
    }

    if (
      input.format === "md" &&
      input.selectionText.trim().length > 0 &&
      proposed !== input.selectionText
    ) {
      const text = new TextDecoder("utf-8").decode(original);
      const updated = text.replace(input.selectionText, proposed);
      const bytes = new Uint8Array(Buffer.from(updated, "utf8"));
      yield* Effect.tryPromise(() => atomicWriteFile(targetPath, bytes));
      return {
        ok: true,
        summary: "Updated Markdown selection.",
        proposedText: proposed,
        revisionId: rev.revisionId,
        contentHash: sha256Hex(bytes),
      };
    }

    return {
      ok: true,
      summary: `Ready to apply "${instr}" in the active chat thread.`,
      proposedText: proposed,
      revisionId: rev.revisionId,
      contentHash: sha256Hex(original),
    };
  }, mapError("editSelection"));

  return OfficeEditService.of({
    saveBytes,
    fileHash,
    listRevisions,
    restoreRevision,
    listRedlines,
    applyRedlineAction,
    editSelection,
    editDocumentOps,
    folderIndex,
  });
});

export const layer = Layer.effect(OfficeEditService, make);

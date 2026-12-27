// @effect-diagnostics nodeBuiltinImport:off globalDate:off effectTryWithoutCatch:off -- Revision backup files live on disk with ISO timestamps and best-effort pruning.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { OfficeRevision } from "@von/contracts";
import * as HostProcess from "@von/shared/HostProcess";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { assertPathWithinRoot, atomicWriteFile, sha256Hex } from "./officeSecurity.ts";

const MAX_REVISIONS_PER_FILE = 20;

function normalizeFilePathKey(filePath: string, isWindows: boolean): string {
  const resolved = NodePath.resolve(filePath);
  return isWindows ? resolved.toLowerCase() : resolved;
}

export interface OfficeRevisionStoreApi {
  readonly backupBeforeEdit: (
    filePath: string,
    summary: string,
    originalBytes?: Uint8Array,
  ) => Promise<OfficeRevision>;
  readonly listRevisions: (filePath: string) => Promise<ReadonlyArray<OfficeRevision>>;
  readonly restoreRevision: (
    revisionId: string,
    allowedRoot?: string,
  ) => Promise<{
    readonly restored: boolean;
    readonly filePath: string;
    readonly contentHash: string;
    readonly sizeBytes: number;
    readonly message?: string;
  }>;
}

export function makeOfficeRevisionStore(
  sql: SqlClient.SqlClient,
  stateDir: string,
  platform?: NodeJS.Platform,
): OfficeRevisionStoreApi {
  const isWindows = platform ? platform === "win32" : NodePath.sep === "\\";
  void HostProcess.Platform;
  const revisionsDir = NodePath.join(stateDir, "office-revisions");

  const backupBeforeEdit: OfficeRevisionStoreApi["backupBeforeEdit"] = async (
    filePath,
    summary,
    originalBytes,
  ) => {
    const resolved = NodePath.resolve(filePath);
    const bytes = originalBytes ?? new Uint8Array(await NodeFSP.readFile(resolved));
    const hash = sha256Hex(bytes);
    const revisionId = `rev_${NodeCrypto.randomUUID()}`;
    const backupPath = NodePath.join(revisionsDir, `${revisionId}.bin`);
    const createdAt = new Date().toISOString();
    const pathKey = normalizeFilePathKey(resolved, isWindows);

    await NodeFSP.mkdir(revisionsDir, { recursive: true });
    await NodeFSP.writeFile(backupPath, bytes);

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* sql`
          INSERT INTO office_revisions (
            revision_id, file_path, file_path_key, backup_path, content_hash, byte_size, summary, created_at
          )
          VALUES (
            ${revisionId}, ${resolved}, ${pathKey}, ${backupPath}, ${hash}, ${bytes.byteLength}, ${summary}, ${createdAt}
          )
        `;
        // Prune oldest revisions beyond MAX_REVISIONS_PER_FILE
        const rows = yield* sql<{ readonly revision_id: string; readonly backup_path: string }>`
          SELECT revision_id, backup_path FROM office_revisions
          WHERE file_path_key = ${pathKey}
          ORDER BY created_at DESC
        `.pipe(NodeSqliteClient.readOnly);
        if (rows.length > MAX_REVISIONS_PER_FILE) {
          const toDrop = rows.slice(MAX_REVISIONS_PER_FILE);
          for (const drop of toDrop) {
            yield* sql`DELETE FROM office_revisions WHERE revision_id = ${drop.revision_id}`;
            yield* Effect.tryPromise(() => NodeFSP.unlink(drop.backup_path).catch(() => undefined));
          }
        }
      }),
    );

    return {
      revisionId,
      filePath: resolved,
      createdAt,
      summary,
      byteSize: bytes.byteLength,
      contentHash: hash,
    };
  };

  const listRevisions: OfficeRevisionStoreApi["listRevisions"] = async (filePath) => {
    const pathKey = normalizeFilePathKey(filePath, isWindows);
    const rows = await Effect.runPromise(
      sql<{
        readonly revision_id: string;
        readonly file_path: string;
        readonly content_hash: string;
        readonly byte_size: number;
        readonly summary: string;
        readonly created_at: string;
      }>`
        SELECT revision_id, file_path, content_hash, byte_size, summary, created_at
        FROM office_revisions
        WHERE file_path_key = ${pathKey}
        ORDER BY created_at DESC
      `.pipe(NodeSqliteClient.readOnly),
    );
    return rows.map((r) => ({
      revisionId: r.revision_id,
      filePath: r.file_path,
      createdAt: r.created_at,
      summary: r.summary,
      byteSize: r.byte_size,
      contentHash: r.content_hash,
    }));
  };

  const restoreRevision: OfficeRevisionStoreApi["restoreRevision"] = async (
    revisionId,
    allowedRoot,
  ) => {
    const rows = await Effect.runPromise(
      sql<{
        readonly revision_id: string;
        readonly file_path: string;
        readonly backup_path: string;
        readonly content_hash: string;
        readonly byte_size: number;
      }>`
        SELECT revision_id, file_path, backup_path, content_hash, byte_size
        FROM office_revisions
        WHERE revision_id = ${revisionId}
      `.pipe(NodeSqliteClient.readOnly),
    );
    const row = rows[0];
    if (!row) {
      return {
        restored: false,
        filePath: "",
        contentHash: "",
        sizeBytes: 0,
        message: `Revision ${revisionId} not found.`,
      };
    }
    const targetPath = allowedRoot
      ? await assertPathWithinRoot(allowedRoot, row.file_path)
      : row.file_path;
    const backupBytes = new Uint8Array(await NodeFSP.readFile(row.backup_path));
    const writeRes = await atomicWriteFile(targetPath, backupBytes);
    if (!writeRes.ok) {
      return {
        restored: false,
        filePath: targetPath,
        contentHash: row.content_hash,
        sizeBytes: backupBytes.byteLength,
        ...(writeRes.message ? { message: writeRes.message } : {}),
      };
    }
    return {
      restored: true,
      filePath: targetPath,
      contentHash: sha256Hex(backupBytes),
      sizeBytes: backupBytes.byteLength,
    };
  };

  return { backupBeforeEdit, listRevisions, restoreRevision };
}

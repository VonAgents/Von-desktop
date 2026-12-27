// @effect-diagnostics nodeBuiltinImport:off effectTryWithoutCatch:off -- Temp workspace for revision backup unit tests.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { describe, expect } from "vite-plus/test";
import migration134 from "../persistence/Migrations/134_DeepResearchAndOffice.ts";
import { makeOfficeRevisionStore } from "./OfficeRevisionStore.ts";
import { sha256Hex } from "./officeSecurity.ts";

describe("OfficeRevisionStore (Undo & backup safety)", () => {
  it.effect("creates pre-edit snapshots and restores byte-identical original content", () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.tryPromise(() =>
        NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "von-rev-")),
      );
      const dbPath = NodePath.join(tmp, "rev.sqlite");
      const stateDir = NodePath.join(tmp, "state");
      const targetFile = NodePath.join(tmp, "report.docx");

      yield* Effect.ensuring(
        Effect.gen(function* () {
          const original = new TextEncoder().encode("ORIGINAL-BINARY-PAYLOAD-V1");
          yield* Effect.tryPromise(() => NodeFSP.writeFile(targetFile, original));

          yield* migration134;
          const sql = yield* SqlClient.SqlClient;
          const store = makeOfficeRevisionStore(sql, stateDir);

          const rev1 = yield* Effect.tryPromise(() =>
            store.backupBeforeEdit(targetFile, "Before edit v2"),
          );
          expect(rev1.contentHash).toBe(sha256Hex(original));

          const modified = new TextEncoder().encode("MODIFIED-PAYLOAD-V2");
          yield* Effect.tryPromise(() => NodeFSP.writeFile(targetFile, modified));
          const list = yield* Effect.tryPromise(() => store.listRevisions(targetFile));
          expect(list.length).toBe(1);
          expect(list[0]?.revisionId).toBe(rev1.revisionId);

          const restored = yield* Effect.tryPromise(() =>
            store.restoreRevision(rev1.revisionId, tmp),
          );
          expect(restored.restored).toBe(true);
          expect(restored.contentHash).toBe(sha256Hex(original));
          const diskBytes = yield* Effect.tryPromise(
            async () => new Uint8Array(await NodeFSP.readFile(targetFile)),
          );
          expect(diskBytes).toEqual(original);
        }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: dbPath }))),
        Effect.tryPromise(() => NodeFSP.rm(tmp, { recursive: true, force: true })).pipe(
          Effect.ignore,
        ),
      );
    }),
  );
});

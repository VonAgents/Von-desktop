import { layer } from "@effect/vitest";
import { ProjectId } from "@von/contracts";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { expect } from "vite-plus/test";

import migration133 from "../persistence/Migrations/133_Memory.ts";
import { autoCaptureMemories } from "./AutoMemoryService.ts";
import * as MemoryStore from "./MemoryStore.ts";

const makeTestLayer = () => {
  const clientLayer = NodeSqliteClient.layer({ filename: ":memory:" }).pipe(Layer.orDie);
  const schemaSetup = Layer.effectDiscard(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        CREATE TABLE IF NOT EXISTS memory_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `;
      yield* migration133;
    }),
  ).pipe(Layer.provide(clientLayer));

  return Layer.mergeAll(
    clientLayer,
    schemaSetup,
    MemoryStore.layer.pipe(Layer.provide(clientLayer)),
  );
};

layer(makeTestLayer())("NotebookMemoryScope", (it) => {
  it.effect("isolates notebook, global, and both memory modes in list and renderContext", () =>
    Effect.gen(function* () {
      const notebookA = ProjectId.make("nb-a");
      const notebookB = ProjectId.make("nb-b");
      const store = yield* MemoryStore.MemoryStore;
      yield* store.clear();

      yield* store.save({
        title: "Global tone",
        content: "Keep replies concise and friendly.",
        projectId: null,
      });
      yield* store.save({
        title: "Notebook A goal",
        content: "Plan Q1 launch milestones.",
        projectId: notebookA,
      });
      yield* store.save({
        title: "Notebook B goal",
        content: "Track household grocery budget.",
        projectId: notebookB,
      });

      const onlyA = yield* store.list({ projectId: notebookA, memoryMode: "notebook" });
      expect(onlyA.map((m) => m.title)).toEqual(["Notebook A goal"]);

      const globalOnly = yield* store.list({ projectId: notebookA, memoryMode: "global" });
      expect(globalOnly.map((m) => m.title)).toEqual(["Global tone"]);

      const both = yield* store.list({ projectId: notebookA, memoryMode: "both" });
      expect(both.map((m) => m.title).sort()).toEqual(["Global tone", "Notebook A goal"]);

      const renderedNotebook = yield* store.renderContext({
        projectId: notebookA,
        memoryMode: "notebook",
        promptText: "launch",
      });
      expect(renderedNotebook).toContain("Notebook A goal");
      expect(renderedNotebook).not.toContain("Global tone");
      expect(renderedNotebook).not.toContain("Notebook B goal");

      const renderedGlobal = yield* store.renderContext({
        projectId: notebookA,
        memoryMode: "global",
        promptText: "launch",
      });
      expect(renderedGlobal).toContain("Global tone");
      expect(renderedGlobal).not.toContain("Notebook A goal");
    }),
  );

  it.effect("coerces auto-captured memories according to notebook memoryMode", () =>
    Effect.gen(function* () {
      const notebookA = ProjectId.make("nb-a");
      const store = yield* MemoryStore.MemoryStore;
      yield* store.clear();

      yield* autoCaptureMemories({
        memoryStore: store,
        projectId: notebookA,
        memoryMode: "notebook",
        promptText: "My name is Maya.",
      });
      const allAfterNotebook = yield* store.list();
      expect(allAfterNotebook).toHaveLength(1);
      expect(allAfterNotebook[0]?.projectId).toBe(notebookA);

      yield* store.clear();
      yield* autoCaptureMemories({
        memoryStore: store,
        projectId: notebookA,
        memoryMode: "global",
        promptText: "My default repo is von-desktop.",
      });
      const allAfterGlobal = yield* store.list();
      expect(allAfterGlobal).toHaveLength(1);
      expect(allAfterGlobal[0]?.projectId).toBeNull();
    }),
  );
});

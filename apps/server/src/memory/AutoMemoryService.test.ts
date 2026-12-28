import { layer } from "@effect/vitest";
import { ProjectId } from "@von/contracts";
import * as NodeSqliteClient from "@von/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { expect } from "vite-plus/test";

import migration133 from "../persistence/Migrations/133_Memory.ts";
import { autoCaptureMemories, extractDurableMemories } from "./AutoMemoryService.ts";
import { layer as layerMemoryStore, MemoryStore } from "./MemoryStore.ts";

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
    layerMemoryStore.pipe(Layer.provide(clientLayer)),
  );
};

layer(makeTestLayer())("AutoMemoryService", (it) => {
  it.effect("extracts durable user preferences, people, and app defaults cleanly", () =>
    Effect.sync(() => {
      const extracted = extractDurableMemories(
        "Use Slack: My name is Riya. Post updates to #product. Sarah Chen is my manager.",
      );
      expect(extracted).toEqual([
        {
          title: "Preferred name",
          content: "The user's name is Riya.",
          scope: "global",
        },
        {
          title: "Default Slack channel",
          content: "Post updates to Slack channel #product.",
          scope: "global",
        },
        {
          title: "Contact: Sarah Chen",
          content: "Sarah Chen is the user's manager.",
          scope: "global",
        },
      ]);

      const scoped = extractDurableMemories("My default repo is acme/web.");
      expect(scoped).toEqual([
        {
          title: "Default repo",
          content: "The user's default repo is acme/web.",
          scope: "project",
        },
      ]);

      const capped = extractDurableMemories(
        "Call me Alex. I live in Mumbai. My timezone is IST. I prefer brief bullets.",
      );
      expect(capped).toHaveLength(3);
    }),
  );

  it.effect("skips trivial turns, questions, transient tasks, code blocks, and secrets", () =>
    Effect.sync(() => {
      expect(extractDurableMemories("ok")).toEqual([]);
      expect(extractDurableMemories("thanks!")).toEqual([]);
      expect(extractDurableMemories("What is my name?")).toEqual([]);
      expect(extractDurableMemories("Keep replies short today.")).toEqual([]);
      expect(
        extractDurableMemories("Remember that my api_key=sk_live_1234567890abcdef1234"),
      ).toEqual([]);
      expect(extractDurableMemories("Remember that ```const a = 1```")).toEqual([]);
      expect(extractDurableMemories("My name is Bob?")).toEqual([]);
    }),
  );

  it.effect("captures automatically into MemoryStore and respects the enabled toggle", () =>
    Effect.gen(function* () {
      const store = yield* MemoryStore;
      yield* store.clear();
      yield* store.setEnabled(true);

      const projId = "proj-1" as ProjectId;
      const savedCount = yield* autoCaptureMemories({
        memoryStore: store,
        projectId: projId,
        promptText: "Keep replies short with crisp bullets. My default repo is von-desktop.",
      });
      expect(savedCount).toBe(2);

      const list = yield* store.list({ projectId: projId });
      expect(list.some((m) => m.title === "Replies style" && m.projectId === null)).toBe(true);
      expect(list.some((m) => m.title === "Default repo" && m.projectId === projId)).toBe(true);

      yield* store.setEnabled(false);
      const disabledCount = yield* autoCaptureMemories({
        memoryStore: store,
        projectId: projId,
        promptText: "My name is Nina.",
      });
      expect(disabledCount).toBe(0);
      yield* store.setEnabled(true);
    }),
  );
});

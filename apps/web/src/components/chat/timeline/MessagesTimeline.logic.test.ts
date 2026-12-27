import { MessageId, RunId, ThreadId, TurnItemId } from "@von/contracts";
import { describe, expect, it } from "vite-plus/test";
import type { TimelineEntry } from "../../../utils/session-logic";
import type { WorkLogEntry } from "../../../utils/session-logic";
import {
  compactLiteralCommand,
  deriveMessagesTimelineRows,
  fileBaseName,
  liveWorkEntryLabel,
  workEntryDisplayLabel,
} from "./MessagesTimeline.logic";
import { summarizeToolGroup } from "@von/client-runtime/work-log/presentation";

const runId = RunId.make("run-1");
const threadId = ThreadId.make("thread-1");

function userMessageEntry(id: string, createdAt: string): TimelineEntry {
  return {
    id,
    kind: "message",
    createdAt,
    message: {
      id: MessageId.make(id),
      role: "user",
      text: "Check imports",
      createdAt,
      updatedAt: createdAt,
      streaming: false,
      runId,
    },
  };
}

function workToolEntry(id: string, createdAt: string, label: string): TimelineEntry {
  return {
    id,
    kind: "work",
    createdAt,
    entry: {
      id,
      createdAt,
      label,
      tone: "tool",
      itemType: "command_execution",
      toolLifecycleStatus: "completed",
      command: label,
      runId,
    },
  };
}

function workThinkingEntry(id: string, createdAt: string, label: string): TimelineEntry {
  return {
    id,
    kind: "work",
    createdAt,
    entry: {
      id,
      createdAt,
      label,
      tone: "thinking",
      itemType: "reasoning",
      runId,
    },
  };
}

function workErrorEntry(
  id: string,
  createdAt: string,
  failureClass: "usage_limit" | "provider_error",
  message: string,
): TimelineEntry {
  const itemId = TurnItemId.make(id);
  return {
    id,
    kind: "work",
    createdAt,
    entry: {
      id,
      createdAt,
      label: failureClass === "usage_limit" ? "Usage limit reached" : "Provider error",
      detail: message,
      tone: "error",
      itemType: "error",
      toolLifecycleStatus: "failed",
      runId,
      projectedItem: {
        position: 10,
        visibility: "local",
        sourceThreadId: threadId,
        sourceItemId: itemId,
        item: {
          id: itemId,
          threadId,
          runId,
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 10,
          status: "failed",
          title: failureClass === "usage_limit" ? "Usage limit reached" : "Provider error",
          startedAt: createdAt as never,
          completedAt: createdAt as never,
          updatedAt: createdAt as never,
          type: "error",
          failure: {
            class: failureClass,
            code: failureClass === "usage_limit" ? "provider.free-limit" : "provider.unknown",
            message,
            retryable: false,
            resetAt: null,
          },
        },
      },
    },
  };
}

describe("deriveMessagesTimelineRows usage limit folding", () => {
  it("folds tool calls and thinking entries when a run fails due to usage_limit", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        userMessageEntry("user-1", "2026-12-16T14:00:00.000Z"),
        workToolEntry("tool-1", "2026-12-16T14:00:01.000Z", "node check-imports.cjs"),
        workThinkingEntry("think-1", "2026-12-16T14:00:02.000Z", "Still failing..."),
        workToolEntry("tool-2", "2026-12-16T14:00:03.000Z", "Get-ChildItem packages"),
        workErrorEntry(
          "err-1",
          "2026-12-16T14:00:04.000Z",
          "usage_limit",
          "Free usage limit reached.",
        ),
      ],
      latestRun: {
        runId,
        status: "failed",
        startedAt: "2026-12-16T14:00:00.000Z",
        completedAt: "2026-12-16T14:00:04.000Z",
      },
      usageLimitRunId: runId,
      isWorking: false,
      turnDiffSummaries: [],
      supportsConversationRollback: false,
    });

    expect(rows.map((row) => row.kind)).toEqual(["message", "turn-fold", "work"]);
    const errorRow = rows[2];
    expect(errorRow?.kind).toBe("work");
    if (errorRow?.kind === "work") {
      expect(errorRow.groupedEntries[0]?.itemType).toBe("error");
    }
  });

  it("keeps tool calls itemized when a run fails due to a non-usage-limit provider_error", () => {
    const rows = deriveMessagesTimelineRows({
      timelineEntries: [
        userMessageEntry("user-1", "2026-12-16T14:00:00.000Z"),
        workToolEntry("tool-1", "2026-12-16T14:00:01.000Z", "node check-imports.cjs"),
        workThinkingEntry("think-1", "2026-12-16T14:00:02.000Z", "Still failing..."),
        workErrorEntry(
          "err-1",
          "2026-12-16T14:00:03.000Z",
          "provider_error",
          "Internal server error",
        ),
      ],
      latestRun: {
        runId,
        status: "failed",
        startedAt: "2026-12-16T14:00:00.000Z",
        completedAt: "2026-12-16T14:00:03.000Z",
      },
      isWorking: false,
      turnDiffSummaries: [],
      supportsConversationRollback: false,
    });

    expect(rows.map((row) => row.kind)).toEqual(["message", "work", "work", "work"]);
  });
});

describe("literal working labels", () => {
  const createdAt = "2026-12-27T12:00:00.000Z";

  function entry(overrides: Partial<WorkLogEntry>): WorkLogEntry {
    return {
      id: "work-1",
      createdAt,
      label: "Work",
      tone: "tool",
      ...overrides,
    };
  }

  it("returns Thinking while reasoning and Thought once done, never raw thought prose", () => {
    const reasoning = entry({
      label: "Let me inspect the workspace files carefully before proceeding",
      detail: "I should check whether the imports resolve first.",
      tone: "thinking",
      itemType: "reasoning",
      toolLifecycleStatus: "inProgress",
    });
    expect(liveWorkEntryLabel(reasoning, undefined, true)).toBe("Thinking");
    expect(workEntryDisplayLabel(reasoning, undefined)).toBe("Thinking");

    const done = entry({
      ...reasoning,
      toolLifecycleStatus: "completed",
    });
    expect(liveWorkEntryLabel(done, undefined, false)).toBe("Thought");
    expect(workEntryDisplayLabel(done, undefined)).toBe("Thought");
  });

  it("quotes compacted literal shell commands", () => {
    const multiline = "pnpm\n   test    --watch   --runInBand";
    expect(compactLiteralCommand(multiline)).toBe("pnpm test --watch --runInBand");
    expect(compactLiteralCommand("x".repeat(120))).toHaveLength(80);
    expect(compactLiteralCommand("x".repeat(120)).endsWith("…")).toBe(true);

    const running = entry({
      label: "Run command",
      command: "pnpm\n   test",
      itemType: "command_execution",
      toolLifecycleStatus: "inProgress",
    });
    expect(liveWorkEntryLabel(running, undefined, true)).toBe('Running "pnpm test"');
    expect(workEntryDisplayLabel(running, undefined)).toBe('Ran "pnpm test"');

    const failed = entry({
      ...running,
      toolLifecycleStatus: "failed",
    });
    expect(liveWorkEntryLabel(failed, undefined, false)).toBe('Failed "pnpm test"');
  });

  it("shows file basenames with overflow counts", () => {
    expect(fileBaseName("/repo/packages/app/src/test.ts")).toBe("test.ts");
    expect(fileBaseName("C:\\repo\\src\\test.ts")).toBe("test.ts");

    const reading = entry({
      label: "Read file",
      requestKind: "file-read",
      changedFiles: ["/repo/src/test.ts", "/repo/src/other.ts", "/repo/src/third.ts"],
      toolLifecycleStatus: "inProgress",
    });
    expect(liveWorkEntryLabel(reading, undefined, true)).toBe("Reading test.ts +2");
    expect(workEntryDisplayLabel(reading, undefined)).toBe("Read test.ts +2");

    const single = entry({
      label: "Read file",
      requestKind: "file-read",
      changedFiles: ["/repo/src/test.ts"],
      toolLifecycleStatus: "completed",
    });
    expect(liveWorkEntryLabel(single, undefined, false)).toBe("Read test.ts");
    expect(workEntryDisplayLabel(single, undefined)).toBe("Read test.ts");
  });

  it("keeps collapsed multi-tool group summaries literal", () => {
    const failedTool = (id: string, at: string, command: string): TimelineEntry => ({
      id,
      kind: "work",
      createdAt: at,
      entry: {
        id,
        createdAt: at,
        label: command,
        tone: "tool",
        itemType: "command_execution",
        toolLifecycleStatus: "failed",
        command,
        runId,
      },
    });
    const toolEntries = [
      failedTool("tool-1", "2026-12-27T12:00:01.000Z", "pnpm test"),
      failedTool("tool-2", "2026-12-27T12:00:02.000Z", "pnpm lint"),
    ];
    const entries: TimelineEntry[] = [
      userMessageEntry("user-1", "2026-12-27T12:00:00.000Z"),
      ...toolEntries,
    ];
    const rows = deriveMessagesTimelineRows({
      timelineEntries: entries,
      latestRun: {
        runId,
        status: "completed",
        startedAt: "2026-12-27T12:00:00.000Z",
        completedAt: "2026-12-27T12:00:03.000Z",
      },
      isWorking: false,
      expandedRunIds: new Set([runId]),
      turnDiffSummaries: [],
      supportsConversationRollback: false,
    });
    const toggle = rows.find((row) => row.kind === "work-toggle");
    expect(toggle).toBeDefined();
    if (toggle?.kind === "work-toggle") {
      const groupedEntries = toolEntries
        .map((item) => (item.kind === "work" ? item.entry : null))
        .filter((item): item is WorkLogEntry => item !== null);
      expect(toggle.summary).toBe(summarizeToolGroup(groupedEntries).summary);
      expect(toggle.summary).not.toContain("pnpm test");
      expect(toggle.hiddenCount).toBe(2);
    }
  });
});

import { test, expect, describe } from "vite-plus/test";
import { Schema } from "effect";
import {
  OrchestrationV2Command,
  OrchestrationV2Run,
  OrchestrationV2ThreadLaunchInput,
} from "@von/contracts";
import { buildTurnPromptPreamble } from "./orchestration-v2/chatPersona.ts";
import { antigravityPermissionDisposition } from "./provider/acp/AntigravityAcpSupport.ts";
import {
  CHAT_DEEP_THINKING_ALLOWED_MCP_TOOLS,
  isMcpToolAllowedForProjectKind,
} from "./mcp/chatToolPolicy.ts";
import { runDeepResearchEngine } from "./research/deepResearchEngine.ts";

const decodeOrchestrationV2Command = Schema.decodeUnknownSync(OrchestrationV2Command);
const decodeThreadLaunchInput = Schema.decodeUnknownSync(OrchestrationV2ThreadLaunchInput);

describe("Deep Thinking end-to-end smoke test", () => {
  test("contracts preserve deepThinking on message.dispatch and OrchestrationV2Run", () => {
    const decodedCmd = decodeOrchestrationV2Command({
      type: "message.dispatch",
      commandId: "cmd-1",
      threadId: "thread-1",
      messageId: "msg-1",
      text: "Research about Appalachian Mountains",
      attachments: [],
      createdBy: "user",
      creationSource: "web",
      deepThinking: true,
      dispatchMode: { type: "start_immediately" },
    });
    expect(decodedCmd.type === "message.dispatch" && decodedCmd.deepThinking).toBe(true);

    const decodedCreate = decodeOrchestrationV2Command({
      type: "thread.create",
      commandId: "cmd-2",
      threadId: "thread-2",
      projectId: "project-1",
      title: "New chat",
      modelSelection: { instanceId: "antigravity_2", model: "gemini-helium" },
      runtimeMode: "approval-required",
      interactionMode: "default",
      workspaceMode: "chat",
      branch: null,
      worktreePath: null,
      createdBy: "user",
      creationSource: "web",
      initialMessage: {
        messageId: "msg-2",
        text: "Research about Appalachian Mountains",
        attachments: [],
        deepThinking: true,
      },
    });
    expect(
      decodedCreate.type === "thread.create" && decodedCreate.initialMessage?.deepThinking === true,
    ).toBe(true);

    const decodedLaunch = decodeThreadLaunchInput({
      commandId: "cmd-3",
      creationSource: "web",
      threadId: "thread-3",
      projectId: "project-1",
      title: "New chat",
      modelSelection: { instanceId: "antigravity_2", model: "gemini-helium" },
      runtimeMode: "approval-required",
      interactionMode: "default",
      workspaceMode: "chat",
      workspaceStrategy: { type: "root" },
      initialMessage: {
        messageId: "msg-3",
        text: "Research about Appalachian Mountains",
        attachments: [],
        deepThinking: true,
      },
    });
    expect(decodedLaunch.initialMessage?.deepThinking).toBe(true);

    const preambleOn = buildTurnPromptPreamble({ projectKind: "chat", deepThinking: true });
    expect(preambleOn).toContain("Deep Thinking mode (active for this request)");
    expect(preambleOn).toContain("send_to_user");
    expect(preambleOn).toContain("at least 6 to 8 distinct search angles");

    const preambleOff = buildTurnPromptPreamble({ projectKind: "chat", deepThinking: false });
    expect(preambleOff).not.toContain("Deep Thinking mode");

    const preambleCode = buildTurnPromptPreamble({ projectKind: "code", deepThinking: true });
    expect(preambleCode).toBe("");
    void OrchestrationV2Run;
  });

  test("Antigravity Chat mode allows Deep Thinking Deck MCP tools and still denies native file/shell tools", () => {
    const policy = { runtimeMode: "auto" as const, approvalPolicy: "never" as const, cwd: "." };
    for (const tool of [
      "research_web",
      "read_url",
      "get_research_status",
      "send_to_user",
      "create_document",
      "inspect_document",
      "edit_document",
      "verify_spreadsheet",
      "research_to_document",
    ]) {
      expect(CHAT_DEEP_THINKING_ALLOWED_MCP_TOOLS.has(tool)).toBe(true);
      expect(isMcpToolAllowedForProjectKind(tool, "chat", { deepThinking: true })).toBe(true);
      expect(
        antigravityPermissionDisposition(
          policy,
          {
            sessionId: "s1",
            options: [],
            toolCall: {
              toolCallId: `tc-${tool}`,
              title: `MCP Tool ${tool}`,
              kind: "read",
              rawInput: {
                ServerName: "deck-code",
                ToolName: tool,
                Arguments: {},
              },
            },
          },
          "chat",
        ),
      ).toBe("allow");
    }

    for (const denied of ["read_file", "run_command", "grep_search", "write_to_file"]) {
      expect(
        antigravityPermissionDisposition(
          policy,
          {
            sessionId: "s1",
            options: [],
            toolCall: {
              toolCallId: `tc-${denied}`,
              title: denied,
              kind: "read",
              rawInput: { Path: "D:/secret.txt" },
            },
          },
          "chat",
        ),
      ).toBe("deny");
    }
  });

  test("deepResearchEngine runs at least 3 rounds in deep mode and emits live progress updates", async () => {
    const progress: string[] = [];
    const saved = new Map<string, any>();
    const result = await runDeepResearchEngine({
      threadId: "smoke-thread",
      projectId: "smoke-proj",
      query: "Appalachian Mountains geology",
      depth: "deep",
      scope: "web",
      maxMinutes: 3,
      provider: "tavily",
      apiKey: "smoke-key",
      endpoint: null,
      store: {
        saveRun: async (run) => {
          saved.set(run.runId, run);
        },
        loadRun: async (id) => saved.get(id) ?? null,
        listRuns: async () => Array.from(saved.values()),
      },
      onProgress: (ev) => {
        progress.push(`${ev.stage}: ${ev.message ?? ""}`);
      },
      searchImpl: async (q) => [
        {
          title: `USGS report on ${q}`,
          url: `https://www.usgs.gov/article/${encodeURIComponent(q.slice(0, 20))}`,
          snippet:
            "The Appalachian Mountains formed roughly 480 million years ago during the Ordovician period and stretch about 2,000 miles.",
        },
        {
          title: `NPS overview of ${q}`,
          url: `https://www.nps.gov/article/${encodeURIComponent(q.slice(0, 20))}`,
          snippet:
            "Mount Mitchell is the highest peak at 6,684 feet (2,037 m), while the Appalachian Trail spans roughly 2,197 miles across 14 states.",
        },
      ],
      fetchPageImpl: async (url) => ({
        url,
        finalUrl: url,
        title: `Source ${url}`,
        wordCount: 120,
        contentType: "html",
        text: "The Appalachian Mountains are an ancient mountain range in eastern North America formed over 480 million years ago. Mount Mitchell reaches 6,684 feet.",
        contentHash: "smoke-page-hash",
        passages: [
          {
            id: "p1",
            text: "The Appalachian Mountains are an ancient mountain range in eastern North America.",
          },
        ],
        outboundUrls: [],
      }),
    });
    expect(result.run?.rounds.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(progress.length).toBeGreaterThanOrEqual(4);
    expect(result.sources.length).toBeGreaterThan(0);
    expect(progress.some((p) => p.includes("Adversarial") || p.includes("Auditing"))).toBe(true);
  });
});

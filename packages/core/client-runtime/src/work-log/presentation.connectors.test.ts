import { describe, expect, it } from "vite-plus/test";
import { resolveT3McpToolPresentation as resolveCopyPresentation } from "@von/shared/deckMcpToolPresentationCopy";
import {
  isComposioConnectorLogoUrl,
  isDarkMonochromeConnectorLogoUrl,
  resolveConnectorDisplayName,
  resolveConnectorMention,
  resolveConnectorToolLogoUrl,
} from "@von/shared/deckMcpToolPresentation";
import {
  resolveToolGroupIcon,
  resolveWorkEntryToolIcon,
  resolveWorkEntryToolPresentation,
  summarizeToolGroup,
  type WorkLogPresentationEntry,
} from "./presentation.ts";
import { summarizeT3ToolCalls } from "../deckToolSummary.ts";

function makeEntry(
  overrides: Partial<WorkLogPresentationEntry> & { id: string },
): WorkLogPresentationEntry {
  return {
    createdAt: "2026-12-27T12:00:00.000Z",
    label: "connectors_execute",
    tone: "tool",
    itemType: "dynamic_tool",
    toolLifecycleStatus: "completed",
    ...overrides,
  };
}

describe("connector tool presentation", () => {
  it("resolves curated and custom connector names cleanly", () => {
    expect(resolveConnectorDisplayName("gmail")).toBe("Gmail");
    expect(resolveConnectorDisplayName("googlecalendar")).toBe("Google Calendar");
    expect(resolveConnectorDisplayName("github")).toBe("GitHub");
    expect(resolveConnectorDisplayName("cal")).toBe("Cal.com");
    expect(resolveConnectorDisplayName("my_custom_app")).toBe("My Custom App");
    expect(resolveConnectorDisplayName("random query", { knownOnly: true })).toBeNull();
  });

  it("shows app names for running, completed, and failed connector rows", () => {
    const running = makeEntry({
      id: "1",
      toolTitle: "mcp__deck-code__connectors_execute",
      toolLifecycleStatus: "inProgress",
      toolData: { arguments: { connectorId: "gmail", actionSlug: "GMAIL_FETCH_EMAILS" } },
    });
    expect(resolveWorkEntryToolPresentation(running)?.displayName).toBe(
      "Checking recent Gmail messages",
    );

    const completed = makeEntry({
      id: "2",
      toolTitle: "connectors_execute",
      toolLifecycleStatus: "completed",
      toolData: {
        input: JSON.stringify({ connectorId: "slack", actionSlug: "SLACK_SEND_MESSAGE" }),
      },
    });
    expect(resolveWorkEntryToolPresentation(completed)?.displayName).toBe("Sent Slack message");

    const failed = makeEntry({
      id: "3",
      toolTitle: "connectors_execute",
      toolLifecycleStatus: "failed",
      toolData: { arguments: { actionSlug: "GOOGLECALENDAR_EVENTS_LIST" } },
    });
    expect(resolveWorkEntryToolPresentation(failed)?.displayName).toBe(
      "Failed to check Google Calendar events",
    );

    const search = makeEntry({
      id: "4",
      toolTitle: "connectors_search_actions",
      toolLifecycleStatus: "inProgress",
      toolData: { arguments: { toolkitSlug: "notion", query: "create page" } },
    });
    expect(resolveWorkEntryToolPresentation(search)?.displayName).toBe("Searching Notion actions");

    const checkGmail = makeEntry({
      id: "5",
      toolTitle: "connectors_list",
      toolLifecycleStatus: "completed",
      toolData: { arguments: { query: "gmail" } },
    });
    expect(resolveWorkEntryToolPresentation(checkGmail)?.displayName).toBe("Checked Gmail");

    const checkAll = makeEntry({
      id: "6",
      toolTitle: "connectors_list",
      toolLifecycleStatus: "inProgress",
      toolData: { arguments: {} },
    });
    expect(resolveWorkEntryToolPresentation(checkAll)?.displayName).toBe("Checking connected apps");
  });

  it("unwraps deferred tool_call proxy envelopes for connector calls", () => {
    const proxied = makeEntry({
      id: "proxy-1",
      toolTitle: "tool_call",
      toolLifecycleStatus: "inProgress",
      toolData: {
        input: {
          name: "connectors_execute",
          arguments: { connectorId: "gmail", actionSlug: "GMAIL_FETCH_EMAILS" },
        },
      },
    });
    expect(resolveWorkEntryToolPresentation(proxied)?.displayName).toBe(
      "Checking recent Gmail messages",
    );
    expect(summarizeToolGroup([proxied]).summary).toBe("Checking recent Gmail messages");
    expect(
      resolveCopyPresentation("tool_call", {
        name: "connectors_execute",
        arguments: { connectorId: "gmail" },
      })?.displayName,
    ).toBe("Use Gmail");
  });

  it("summarizes single and multiple apps by name in grouped summaries", () => {
    expect(
      summarizeT3ToolCalls("connectors-execute", [
        { input: { connectorId: "gmail" }, output: {}, outcome: "completed" },
      ]).label,
    ).toBe("Used Gmail");

    expect(
      summarizeT3ToolCalls("connectors-execute", [
        { input: { connectorId: "gmail" }, output: {}, outcome: "completed" },
        { input: { connectorId: "slack" }, output: {}, outcome: "completed" },
      ]).label,
    ).toBe("Used Gmail and Slack");

    expect(
      summarizeT3ToolCalls("connectors-execute", [{ input: {}, output: {}, outcome: "unfinished" }])
        .label,
    ).toBe("Using connected app");
  });

  it("resolves connector app logo icons for single rows and tool groups", () => {
    const searchGmail = makeEntry({
      id: "logo-search",
      toolTitle: "connectors_search_actions",
      toolLifecycleStatus: "inProgress",
      toolData: { arguments: { toolkitSlug: "gmail", query: "fetch emails" } },
    });
    const execSlack = makeEntry({
      id: "logo-exec",
      toolTitle: "tool_call",
      toolLifecycleStatus: "completed",
      toolData: {
        input: { name: "connectors_execute", arguments: { connectorId: "slack" } },
      },
    });
    const listAll = makeEntry({
      id: "logo-list",
      toolTitle: "connectors_list",
      toolLifecycleStatus: "completed",
      toolData: { arguments: {} },
    });

    expect(resolveWorkEntryToolIcon(searchGmail)).toEqual({
      _tag: "themed-logo",
      logoUrl: "https://logos.composio.dev/api/gmail",
    });
    // Cached icon object reference stays stable across timeline recomputations.
    expect(resolveWorkEntryToolIcon(searchGmail)).toBe(resolveWorkEntryToolIcon(searchGmail));
    expect(resolveWorkEntryToolIcon(execSlack)).toEqual({
      _tag: "themed-logo",
      logoUrl: "https://logos.composio.dev/api/slack",
    });
    expect(resolveWorkEntryToolIcon(listAll)).toBeUndefined();
    expect(resolveToolGroupIcon([listAll, execSlack, searchGmail])).toEqual({
      _tag: "themed-logo",
      logoUrl: "https://logos.composio.dev/api/slack",
    });
    expect(
      resolveConnectorToolLogoUrl("connectors_execute", {
        actionSlug: "GOOGLECALENDAR_EVENTS_LIST",
      }),
    ).toBe("https://logos.composio.dev/api/googlecalendar");
    expect(isComposioConnectorLogoUrl("https://logos.composio.dev/api/gmail")).toBe(true);
    expect(isDarkMonochromeConnectorLogoUrl("https://logos.composio.dev/api/gmail")).toBe(false);
    expect(isDarkMonochromeConnectorLogoUrl("https://logos.composio.dev/api/github")).toBe(true);
  });

  it("resolves curated connector mention chips cleanly without matching normal prose", () => {
    expect(resolveConnectorMention("Gmail")).toEqual({
      appName: "Gmail",
      slug: "gmail",
      logoUrl: "https://logos.composio.dev/api/gmail",
    });
    expect(resolveConnectorMention("Google Calendar")).toEqual({
      appName: "Google Calendar",
      slug: "googlecalendar",
      logoUrl: "https://logos.composio.dev/api/googlecalendar",
    });
    expect(resolveConnectorMention("caution")).toBeNull();
    expect(resolveConnectorMention("   ")).toBeNull();
  });
});

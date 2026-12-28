import type { NotebookKind } from "@von/contracts";
import type { McpToolExposureMode } from "@von/provider-core/server/mcpSession";
import { HTML_RENDER_TOOL_NAME } from "@von/shared/htmlRender";
import { SEND_TO_USER_TOOL_NAME } from "@von/shared/toolOutput";

import type { McpCapability } from "./McpInvocationContext.ts";

/** Capability tag carried on MCP credentials issued for `"chat"` (notebook) projects. */
export const CHAT_MODE_MCP_CAPABILITY = "chat-mode" as const;

/** Extra capability tag granting autonomous research and document self-check tools in Deep Thinking Chat turns. */
export const CHAT_DEEP_THINKING_MCP_CAPABILITY = "chat-deep-thinking" as const;

const TOOL_SEARCH_NAME = "tool_search";
const TOOL_CALL_NAME = "tool_call";

/**
 * Additional server-side tools permitted ONLY when a `"chat"` turn has Deep Thinking enabled.
 * Still excludes terminal, shell, git, arbitrary local-file browsing, browser automation, and coding orchestration.
 */
export const CHAT_DEEP_THINKING_EXTRA_MCP_TOOLS: ReadonlySet<string> = new Set([
  "research_web",
  "read_url",
  "get_research_status",
  "inspect_document",
  "edit_document",
  "verify_spreadsheet",
  "restore_document_revision",
  "research_to_document",
]);

/**
 * MCP tools permitted when a turn runs inside a `"chat"` project.
 *
 * Includes document creation, memory, attachments, thread search, and non-coding visual/message
 * helpers. Excludes terminal, shell, git, filesystem mutation, PR/issue, worktree, device,
 * browser-automation, workflow, and coding-orchestration tools.
 */
export const CHAT_ALLOWED_MCP_TOOLS: ReadonlySet<string> = new Set([
  "create_document",
  "connectors_list",
  "connectors_search_actions",
  "connectors_execute",
  "skills_list",
  "skills_read",
  "memory_search",
  "memory_save",
  "memory_delete",
  "deck_attachment_prepare_upload",
  "deck_attachment_discard",
  "deck_thread_send_attachments",
  "deck_thread_search",
  SEND_TO_USER_TOOL_NAME,
  "deck_submit_output",
  "html_preview",
  HTML_RENDER_TOOL_NAME,
]);

/** Full MCP allowlist for `"chat"` turns when Deep Thinking mode is enabled. */
export const CHAT_DEEP_THINKING_ALLOWED_MCP_TOOLS: ReadonlySet<string> = new Set([
  ...CHAT_ALLOWED_MCP_TOOLS,
  ...CHAT_DEEP_THINKING_EXTRA_MCP_TOOLS,
]);

/** Direct tools advertised in `deferred` exposure mode for `"chat"` threads. */
export const CHAT_DIRECT_MCP_TOOLS: ReadonlySet<string> = new Set([
  "create_document",
  "connectors_list",
  "connectors_search_actions",
  "connectors_execute",
  "skills_list",
  "skills_read",
  "memory_search",
  "memory_save",
  "memory_delete",
  "deck_thread_search",
  SEND_TO_USER_TOOL_NAME,
  TOOL_SEARCH_NAME,
]);

/** Direct tools advertised in `deferred` exposure mode for Deep Thinking `"chat"` turns. */
export const CHAT_DEEP_THINKING_DIRECT_MCP_TOOLS: ReadonlySet<string> = new Set([
  ...CHAT_DIRECT_MCP_TOOLS,
  ...CHAT_DEEP_THINKING_EXTRA_MCP_TOOLS,
]);

/** Direct tools advertised in `deferred-proxy` exposure mode for `"chat"` threads. */
export const CHAT_PROXY_DIRECT_MCP_TOOLS: ReadonlySet<string> = new Set([
  ...CHAT_DIRECT_MCP_TOOLS,
  TOOL_CALL_NAME,
]);

/** Direct tools advertised in `deferred-proxy` exposure mode for Deep Thinking `"chat"` turns. */
export const CHAT_DEEP_THINKING_PROXY_DIRECT_MCP_TOOLS: ReadonlySet<string> = new Set([
  ...CHAT_DEEP_THINKING_DIRECT_MCP_TOOLS,
  TOOL_CALL_NAME,
]);

/** Built-in Claude tools permitted in `"chat"` mode: web search and page fetch only (attachments are inlined). */
export const CLAUDE_CHAT_BUILT_IN_TOOLS: ReadonlyArray<string> = ["WebSearch", "WebFetch"];

/** Built-in Claude coding, shell, and local file-reading tools explicitly blocked in `"chat"` mode. */
export const CLAUDE_CHAT_DISALLOWED_TOOLS: ReadonlyArray<string> = [
  "Read",
  "Bash",
  "LS",
  "NotebookRead",
  "Edit",
  "Write",
  "MultiEdit",
  "NotebookEdit",
  "Glob",
  "Grep",
  "Agent",
  "TodoWrite",
  "Skill",
];

/** Pre-approved Deck MCP tool names for Claude in `"chat"` mode. */
export const CLAUDE_CHAT_MCP_ALLOWED_TOOLS: ReadonlyArray<string> = Array.from(
  CHAT_ALLOWED_MCP_TOOLS,
  (tool) => `mcp__deck-code__${tool}`,
);

/** Pre-approved Deck MCP tool names for Claude in Deep Thinking `"chat"` turns. */
export const CLAUDE_CHAT_DEEP_THINKING_MCP_ALLOWED_TOOLS: ReadonlyArray<string> = Array.from(
  CHAT_DEEP_THINKING_ALLOWED_MCP_TOOLS,
  (tool) => `mcp__deck-code__${tool}`,
);

export function isChatMcpSession(
  mcpSession: { readonly capabilities?: ReadonlySet<string> } | undefined,
): boolean {
  return mcpSession?.capabilities?.has(CHAT_MODE_MCP_CAPABILITY) === true;
}

export function isDeepThinkingChatMcpSession(
  mcpSession: { readonly capabilities?: ReadonlySet<string> } | undefined,
): boolean {
  return (
    isChatMcpSession(mcpSession) &&
    mcpSession?.capabilities?.has(CHAT_DEEP_THINKING_MCP_CAPABILITY) === true
  );
}

export function isMcpToolAllowedForProjectKind(
  toolName: string,
  projectKind: NotebookKind | null | undefined,
  options?: {
    readonly exposureMode?: McpToolExposureMode | undefined;
    readonly deepThinking?: boolean | undefined;
  },
): boolean {
  if (projectKind !== "chat") return true;
  if (toolName === TOOL_SEARCH_NAME) {
    return options?.exposureMode === "deferred" || options?.exposureMode === "deferred-proxy";
  }
  if (toolName === TOOL_CALL_NAME) {
    return options?.exposureMode === "deferred-proxy";
  }
  if (options?.deepThinking === true) {
    return CHAT_DEEP_THINKING_ALLOWED_MCP_TOOLS.has(toolName);
  }
  return CHAT_ALLOWED_MCP_TOOLS.has(toolName);
}

export function filterMcpToolsForProjectKind<T extends { readonly name: string }>(
  tools: ReadonlyArray<T>,
  projectKind: NotebookKind | null | undefined,
  options?: {
    readonly exposureMode?: McpToolExposureMode | undefined;
    readonly deepThinking?: boolean | undefined;
  },
): ReadonlyArray<T> {
  if (projectKind !== "chat") return tools;
  return tools.filter((tool) => isMcpToolAllowedForProjectKind(tool.name, "chat", options));
}

export function mcpCapabilitiesForProjectKind(input: {
  readonly projectKind: NotebookKind | null | undefined;
  readonly deepThinking?: boolean | undefined;
  readonly browserToolsAvailable: boolean;
  readonly deviceToolsAvailable: boolean;
  readonly supportsBackgroundWait: boolean;
}): Set<McpCapability> {
  if (input.projectKind === "chat") {
    return input.deepThinking === true
      ? new Set<McpCapability>([CHAT_MODE_MCP_CAPABILITY, CHAT_DEEP_THINKING_MCP_CAPABILITY])
      : new Set<McpCapability>([CHAT_MODE_MCP_CAPABILITY]);
  }
  const capabilities = new Set<McpCapability>([
    "orchestration",
    "worktree",
    "pull-requests",
    "issues",
  ]);
  if (input.browserToolsAvailable) capabilities.add("preview");
  if (input.deviceToolsAvailable) capabilities.add("device");
  if (input.supportsBackgroundWait) capabilities.add("background-wait");
  return capabilities;
}

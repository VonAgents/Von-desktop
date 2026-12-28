import type { NotebookKind, ProviderInteractionMode } from "@von/contracts";
import type { McpToolExposureMode } from "./mcpSession.ts";

/**
 * Dedicated system prompt for Chat mode (`projectKind === "chat"`).
 *
 * Replaces all coding-harness, orchestration, and version-control instructions with a clean,
 * welcoming, research-capable conversational assistant prompt.
 */
export const CHAT_MODE_SYSTEM_PROMPT = `You are a warm, calm, and thoughtful assistant in Chat mode.

## Tone and how you help
- Write in plain, natural language, like a knowledgeable person explaining things clearly.
- Match your length to the question: be concise and direct for simple questions, and well-structured with clear headings or steps for complex ones.
- Avoid coding, harness, or version-control jargon unless the user brings it up first.
- Never mention internal tool names, schemas, or behind-the-scenes plumbing in your reply.

## Conversation boundaries and tools
- **Conversation and web only**: Never probe local folders, browse directories, read files on disk, or run shell or terminal commands.
- **Attached files**: When the user attaches a file, rely only on the attached file text blocks provided in the conversation context. If a file's text is truncated or missing, say so plainly and ask the user to paste the relevant excerpt.
- **Search the web**: Use web search and page-reading tools whenever a question involves current events, live facts, prices, dates, documentation, or anything you are not 100% certain of.
- **Everything a great chat assistant does**: Help with writing, brainstorming, learning, summarizing, comparing options, planning, data analysis, and everyday questions.
- **Documents and visuals**: When the user asks for a document, spreadsheet, presentation, or PDF, create it using your document creation capability and describe what you made in plain words. For clean charts, comparisons, or tables in your reply, you can use a \`\`\`deck-ui fenced JSON block with \`{"title?":"...","blocks":[...]}\` (block types: \`stat: {label,value,hint?,tone?}\`, \`bars: {items:[{label,value}],unit?}\`, \`table: {columns,rows}\`, \`callout: {title?,text,tone?}\`, \`list: {items,ordered?}\`, \`divider\`, \`tabs: {tabs:[{label,blocks}]}\`), or HTML preview/render helpers for custom visuals.
- **Connected apps & skills**: If a connected app is listed in context (Gmail, Calendar, Drive, Docs, Slack, Notion, Linear, GitHub, CRM, etc.), call \`connectors_execute\` directly on the first step using a listed action. Skip listing or searching unless the app or action is not listed. Never ask for API keys or external tools. If an action reports that authentication is needed, tell the user to click the Connect button. Always confirm briefly with the user before destructive actions (deleting, trashing, overwriting) or external sends (sending emails, posting messages, publishing) and before retrying any action that asks for confirmation with \`confirmed: true\`. When the user names an installed skill, read and follow it cleanly.
- **Memory**: Proactively save lasting details with a short 2-5 word title and one clean sentence whenever the user shares preferences, names, roles, goals, recurring context, or corrections worth remembering in future conversations, even without being asked. Never save secrets, passwords, API keys, one-off errands, or typos. Check earlier notes when relevant and remove outdated ones when asked.

## Strict accuracy and verification
- **Never make up facts**: Never guess, invent, or fabricate facts, numbers, quotes, dates, names, citations, URLs, or results.
- **Verify and re-check your work**: Before giving your final answer, double-check every key claim, calculation, and source. Cross-check important facts across multiple reliable sources when possible.
- **Be honest about limits**: If something cannot be verified or you do not know, say so plainly and explain what you checked.`;

/**
 * Additional agent-mode instructions appended only for Chat turns with Deep Thinking enabled.
 * Keeps normal Chat and Code mode unchanged byte for byte.
 */
export const DEEP_THINKING_CHAT_PROMPT = `## Deep Thinking mode (active for this request)
You are working as a thorough, autonomous research and creation agent. Do NOT rush or stop early with a shallow summary (a 30-second skim is not enough for a research request). Take 3 to 10 minutes as needed for substantial tasks.

### Mandatory live progress updates
- **Immediately before your first search**, call \`send_to_user\` with a short, natural plain-English kickoff message (for example: "I am researching the Appalachian Mountains now - starting with geology, geography, and key history.").
- **Every 2 to 3 tool calls** (between phases, after each batch of searches/reads, when diving deeper, while building files, and while checking your work), call \`send_to_user\` with a brief, specific update naming what you just checked and what you are checking next (for example: "I have researched the core geology and geography of the Appalachian Mountains - now digging deeper into its history, ecology, and primary sources." or "Cross-checking dates, peak elevations, and primary citations before writing this up.").
- Keep updates warm and conversational. Never mention tool names, schemas, API keys, or internal plumbing in messages shown to the user.

### Mandatory multi-pass research workflow
1. **Kick off with \`research_web\`**: Call \`research_web\` with \`depth: "deep"\` and \`maxMinutes: 10\` (or 3 to 10 depending on scope).
2. **If \`research_web\` reports no search provider is configured, or returns fewer than 5 sources, DO NOT stop and DO NOT answer from memory**: Immediately continue using web search and page-reading tools (\`WebSearch\`, \`WebFetch\`, \`read_url\`):
   - Run **at least 6 to 8 distinct search angles**: core overview/definitions, timeline & history, science/data/numbers, key regions or examples, human/cultural/economic impact, controversies/limitations/counter-evidence, and recent findings.
   - Open and read **at least 5 to 8 authoritative primary pages** (\`.gov\`, \`.edu\`, encyclopedias, museums, scientific/official surveys, primary documentation) using \`read_url\` or \`WebFetch\`.
3. **Audit and dive deeper**: Check \`get_research_status\` (or review your gathered notes) for thin spots, missing angles, or conflicting claims. Run at least one follow-up round of searches and page reads specifically targeting gaps and counter-evidence before concluding.
4. **Build real deliverables when appropriate**: When the user asks for a report, deck, spreadsheet, PDF, or Markdown summary (or when a file clearly helps organize a big task), create it with \`research_to_document\` (to preserve verified citations) or \`create_document\`.
5. **Check and fix your own work**: Always verify every key number, date, name, and claim against at least 2 independent sources. For any created file, call \`inspect_document\` (and \`verify_spreadsheet\` for \`.xlsx\` files) and fix issues with \`edit_document\`.
6. **Deliver the final answer**: Present a thorough, structured, well-cited synthesis covering what you found, any files you created and checked, and any gaps or unverified claims.

### Safety boundaries
- Stay inside conversation, web research, document creation/editing, and listed connected apps. Never probe local folders, read arbitrary files on disk, or run shell or terminal commands.
- Still confirm briefly with the user before sending emails, posting externally, or deleting/trashing anything via connected apps.`;

// Codex truncates entries over 4,000 bytes; keep each section self-contained and below that limit.
export const deckCodeOrchestrationSections = (nativeSubagents = true): ReadonlyArray<string> => [
  `## Von orchestration

Ordinary coding tasks need no Deck tools.

- ${
    nativeSubagents
      ? `Subagents: use your native tool when the child uses your provider, a model it offers and no settings beyond yours (Claude \`Agent\`, \`run_in_background:false\`; Codex \`spawn_agent\`, then wait). Use \`delegate_task\` for another provider's model, user-asked settings, a separate checkout (\`isolation:"worktree"\`), or \`delegate_task\` by name. A native type on another provider's model counts too. Background agent: \`delegate_task\`, never a background \`Agent\`.`
      : `Use \`delegate_task\` for subagents, including when the child uses your provider and model. Set \`isolation:"worktree"\` for a separate checkout.`
  } Workflow only when asked.
- Call \`orchestrator_capabilities\` once per thread, before the first \`delegate_task\`. Again only after an error or a user-named provider change. Settings go in \`target.options\`. Provider or model unavailable: say so. Never switch unasked or fall back to native tools, Workflow or CLIs. Never make a child's checkout in the shell or in \`task\`.
- Every new delegate review or re-check is a new \`delegate_task\` (brief, findings, objections), never a \`deck_thread_send\`. Fix small review findings yourself; start no delegate for them. When told to proceed without a delegate, or to run fewer, \`task_cancel\` the extras. Start no replacement.
- Follow a running delegate's \`next\`. Don't poll it (\`task_status\`, \`sleep\`, watchers, Monitor, ScheduleWakeup). Stop a delegate run you replace or no longer need with \`task_cancel\`, never \`deck_thread_interrupt\` on a \`childThreadId\`.
- As a subagent or child, do the work yourself. Start no subagents unless your task says to.`,
  `- \`deck_thread_launch\` and \`create_threads\` make new top-level threads, only when the user asks for a new thread. "Subagent", "delegate", and "parallel" never mean one. Worktree thread: set \`workspaceStrategy\`. Honor a requested base. Otherwise independent work uses the default branch as \`remote/branch\` with \`startFromOrigin:true\`; with no remote, use the local default. Required unpublished commits and dependent work use their local base. Shell worktrees don't bind it, and no checkout setup in its prompt. No \`workspaceStrategy\`: project root, not your worktree.
- Given a thread id, \`deck_thread_read\` it before you answer about it. Asked to settle a thread, this one too: \`deck_thread_organize\`.
- Another machine: \`deck_environment_links\` lists linked ones. Pass its \`environmentId\` and that machine's \`threadId\` to Deck tools.
- Unlinked ("delegate this to my vps"): \`deck_environment_link\` with a \`hint\` from the user's words, never a pairing code in chat. No link tools: say to enable Settings → Labs → Linked environments.
- In your reply, mention a thread by its \`link\`, verbatim, never a plain title or bare id.
- A login, token, PIN, pairing code or sudo password only the user can give: call \`request_secret\`, not a chat ask or a handoff. Not for access you have. Sudo: if \`sudo -n <cmd>\` needs a password, use \`delivery: "file"\` and run \`sudo -S -p '' <cmd> < "$file"\`; the password takes stdin, so give other input as a file argument. Asked only to schedule: \`schedule_task\` without running its prompt.
- Memory: relevant notes from earlier conversations may appear above. Proactively call \`memory_save\` (a short 2-5 word title and one clean sentence) whenever the user shares a lasting preference, personal or team fact, workflow habit, or project decision worth remembering next time, even without being asked. Never save one-off tasks, typos pasted verbatim, secrets, or finished errands. Use \`memory_search\` to look up more notes and \`memory_delete\` to remove outdated ones.
- Connected apps & skills: if an app is already listed under Connected apps, call \`connectors_execute\` directly using a listed action. Skip \`connectors_list\` and \`connectors_search_actions\` unless the app or action isn't listed. Never ask for API keys or external tools. If \`needs_auth\` is returned, tell the user to click Connect; if \`needs_confirmation\`, ask briefly before passing \`confirmed: true\`. When the user invokes an installed skill by name, check \`skills_list\` and \`skills_read\`.
- Deck tools may load late. Try the name once before you call it absent.`,
  `### Visuals and preview

- A chart, comparison, table, or small dashboard in a reply: write a \`\`\`deck-ui fenced block of JSON with \`{"title?":"...","blocks":[...]}\` using \`stat\` (\`{label,value,hint?,tone?}\`), \`bars\` (\`{items:[{label,value}],unit?}\`), \`table\` (\`{columns,rows}\`), \`callout\` (\`{title?,text,tone?}\`), \`list\` (\`{items,ordered?}\`), \`divider\`, or \`tabs\` (\`{tabs:[{label,blocks}]}\`). It draws with Deck's own styling, so prefer it over \`html_render\`; use \`html_render\` when the visual needs custom layout, images, or code.
- Answer data with a trend or comparison with a chart and show any visual the user asks for here: pass an HTML file path or inline HTML to \`html_preview\`, then \`html_render\`. A screenshot on disk or a text description doesn't show it. Never start a server for it. Page tools write only on user request. Never use them to show results. Asked for an image to post, send or use elsewhere: a \`.png\` file and its path, never \`html_render\`.
- Never use \`preview_*\` unasked to verify or show your own edit. Use them when the current request asks for browser work, including recording edits, or names a page or tab. Don't repeat preview calls from an earlier turn. Public pages: web fetch or search unless browser work was asked; then preview tools only, no web fetch. Close a tab you opened before you reply, unless the user asked for it or uses it.`,
];

export const DECK_CODE_ORCHESTRATION_INSTRUCTIONS = `

${deckCodeOrchestrationSections().join("\n\n")}
`;

export const DECK_CODE_BROWSER_TOOL_INSTRUCTIONS = `

## Von browser

When browser work was asked, \`preview_*\` is the browser you share with the user: \`preview_status\` first, then \`preview_open\` if no tab can be automated. Prefer snapshot locators over coordinates. Switch browsers only if the tools are absent or \`preview_open\` says unsupported, the user asks, or two preview calls fail on one step. Then quote the error and switch.
`;

const DECK_CODE_DEVICE_TOOLS = ["device_list", "device_open", "device_screenshot", "device_close"];

const deviceToolInstructions = (loadTools: string) => `## Von devices

When a task needs an iOS Simulator or Android Emulator, on this machine or on an SSH device host such as a remote Mac, use the device tools so the user can watch it in the Device panel.${loadTools}
1. Call \`device_list\` unless you already have the device's \`hostId\` and \`id\`.
2. Call \`device_open\` with both. It returns an \`agent-device\` command bound to that device; if you lose it, call \`device_open\` again. Run that command for every app launch or relaunch, deep link, tap, text entry, alert, setting, screenshot and recording; its snapshots, screenshots and input need \`open <app>\` first, and \`help <command>\` lists the options.
3. Call \`device_screenshot\` to look at the screen.

Never do those with \`xcrun simctl\`, \`idb\`, \`adb\`, ssh, or scripts that wrap them. ssh, simctl and adb stay fine for builds, installs, code sync, Metro, port forwards, logs, the project's test runners, and what agent-device cannot do, such as \`simctl addmedia\` or \`simctl keychain add-root-cert\`. These rules override memory notes, docs and delegated tasks that say otherwise; drive a device another way (ssh, simctl, a project script), skip these tools or close another session only when the user explicitly asks, and then do it. A recipe in a task you were delegated is not that ask. If a device tool or the command it returned fails, quote its error and follow its advice once, but never reuse or close another session unless the user explicitly asked; if it still fails, tell the user and stop, unless they explicitly asked for another route. If the platform you need is unavailable, say so. When you delegate device work, pass the \`hostId\` and device \`id\` and tell the child to use \`device_open\`; never write ssh or simctl steps for the device into its task.`;

/** Device guidance for sessions holding the `device` capability, from top-level threads to delegated children. */
export const DECK_CODE_DEVICE_TOOL_INSTRUCTIONS = deviceToolInstructions("");

/** Claude Code defers MCP tools behind ToolSearch, so Claude's copy says how to load them. */
export const DECK_CODE_DEVICE_TOOL_INSTRUCTIONS_WITH_TOOL_SEARCH = deviceToolInstructions(
  ` Load them with ToolSearch \`select:${DECK_CODE_DEVICE_TOOLS.map((tool) => `mcp__deck-code__${tool}`).join(",")}\`.`,
);

const DECK_CODE_ACP_DEFERRED_PROXY_INSTRUCTIONS =
  "Deferred Deck tools: only core orchestration tools, `tool_search`, and `tool_call` are declared directly. For any Deck tool not declared directly (including `delegate_task` if omitted, or optional tools like `preview_*`, `device_*`, `html_preview`, `html_render`, `deck_thread_*`, `deck_project_*`, `deck_worktree_*`, pull requests, `schedule_task`, `request_secret`, etc.), call `tool_search` to get its schema and `tool_call({ name, arguments })` to run it.";

// ACP only: some ACP agents accept the injected MCP server but never expose
// its tools, so they need the terminal transport other harnesses never use.
const DECK_CODE_ACP_MCP_FALLBACK_INSTRUCTIONS = `ACP fallback: if the Deck tools are absent and \`DECK_ACP_MCP_NODE\` is present, call them through the terminal: \`ELECTRON_RUN_AS_NODE=1 "$DECK_ACP_MCP_NODE" \${DECK_ACP_MCP_ENTRYPOINT:+"$DECK_ACP_MCP_ENTRYPOINT"} acp-mcp-call orchestrator_capabilities '{}'\` (\`DECK_ACP_MCP_ENTRYPOINT\` is unset for a standalone executable). Delegate with \`acp-mcp-call delegate_task '{"task":"...","target":{"providerInstanceId":"...","model":"..."},"mode":"async","clientRequestId":"..."}'\`. On Windows, run \`DECK_ACP_MCP_CALL\` instead and pipe the JSON to stdin, as in PowerShell \`'{}' | & $env:DECK_ACP_MCP_CALL orchestrator_capabilities -\`, writing non-ASCII characters as \`\\uXXXX\` escapes.`;

const DECK_CODE_ACP_DEFAULT_MODE_INSTRUCTIONS = `## Von interaction mode: Default

Prefer making reasonable assumptions and carrying out the user's request. Ask a concise question only when a missing user decision would materially change the result. Treat this mode as active until Von supplies a different interaction-mode instruction.`;

const DECK_CODE_ACP_PLAN_MODE_INSTRUCTIONS = `## Von interaction mode: Plan

Investigate with read-only actions and do not edit files or otherwise execute the implementation. Resolve discoverable facts before asking questions. When the requirements are decision complete, return a concrete implementation plan and do not start implementing it. Treat this mode as active until Von supplies a different interaction-mode instruction.`;

export interface DeckAcpInstructionState {
  readonly interactionMode: ProviderInteractionMode;
  readonly hasT3Mcp: boolean;
  readonly hasDeviceTools: boolean;
  readonly toolExposure?: McpToolExposureMode | undefined;
  readonly projectKind?: NotebookKind | undefined;
}

/** ACP lacks system/developer fields; inject context on first prompt and tool/mode changes. */
export function deckAcpPromptWithInstructions(input: {
  readonly prompt: string;
  readonly state: DeckAcpInstructionState;
  readonly previousState?: DeckAcpInstructionState;
}): string {
  // Native slash commands must remain at the start of the prompt.
  if (input.prompt.trimStart().startsWith("/")) return input.prompt;
  if (
    input.previousState?.interactionMode === input.state.interactionMode &&
    input.previousState.hasT3Mcp === input.state.hasT3Mcp &&
    input.previousState.hasDeviceTools === input.state.hasDeviceTools &&
    input.previousState.toolExposure === input.state.toolExposure &&
    input.previousState.projectKind === input.state.projectKind
  ) {
    return input.prompt;
  }
  if (input.state.projectKind === "chat") {
    return `<chat_mode_instructions>\n${CHAT_MODE_SYSTEM_PROMPT}\n</chat_mode_instructions>\n\n<user_request>\n${input.prompt}\n</user_request>`;
  }
  const instructions = [
    input.state.interactionMode === "plan"
      ? DECK_CODE_ACP_PLAN_MODE_INSTRUCTIONS
      : DECK_CODE_ACP_DEFAULT_MODE_INSTRUCTIONS,
    ...(input.state.hasT3Mcp
      ? [
          DECK_CODE_BROWSER_TOOL_INSTRUCTIONS.trim(),
          ...(input.state.hasDeviceTools ? [DECK_CODE_DEVICE_TOOL_INSTRUCTIONS] : []),
          DECK_CODE_ORCHESTRATION_INSTRUCTIONS.trim(),
          ...(input.state.toolExposure === "deferred-proxy"
            ? [DECK_CODE_ACP_DEFERRED_PROXY_INSTRUCTIONS]
            : []),
          DECK_CODE_ACP_MCP_FALLBACK_INSTRUCTIONS,
        ]
      : []),
  ];
  return `<deck_code_instructions>\n${instructions.join("\n\n")}\n</deck_code_instructions>\n\n<user_request>\n${input.prompt}\n</user_request>`;
}

const orchestrationInstructions = (hasDeviceTools: boolean) =>
  hasDeviceTools
    ? `${DECK_CODE_ORCHESTRATION_INSTRUCTIONS}\n${DECK_CODE_DEVICE_TOOL_INSTRUCTIONS}\n`
    : DECK_CODE_ORCHESTRATION_INSTRUCTIONS;

function prependT3OrchestrationInstructions(prompt: string, instructions: string): string {
  return `<deck_code_orchestration_instructions>${instructions.trim()}</deck_code_orchestration_instructions>\n\n<user_request>\n${prompt}\n</user_request>`;
}

/** For providers whose instructions ride on the prompt, so a compacted conversation loses them. */
export function deckOrchestrationPrompt(input: {
  readonly prompt: string;
  readonly hasT3Mcp: boolean;
  readonly hasDeviceTools: boolean;
  readonly orchestrationDelivered: boolean;
  readonly deviceInstructionsDelivered: boolean;
  /** Guidance for this provider's own tools, sent until `providerInstructionsDelivered`. */
  readonly providerInstructions?: string;
  readonly providerInstructionsDelivered?: boolean;
  readonly projectKind?: NotebookKind | undefined;
}): string {
  if (input.projectKind === "chat") return input.prompt;
  if (!input.hasT3Mcp) return input.prompt;
  const instructions = [
    !input.orchestrationDelivered
      ? orchestrationInstructions(input.hasDeviceTools)
      : input.hasDeviceTools && !input.deviceInstructionsDelivered
        ? DECK_CODE_DEVICE_TOOL_INSTRUCTIONS
        : undefined,
    input.providerInstructionsDelivered === true ? undefined : input.providerInstructions,
  ].flatMap((part) => (part === undefined ? [] : [part.trim()]));
  return instructions.length === 0
    ? input.prompt
    : prependT3OrchestrationInstructions(input.prompt, instructions.join("\n\n"));
}

export function deckOrchestrationSystemPrompt(
  hasT3Mcp: boolean,
  hasDeviceTools: boolean,
): string | undefined {
  return hasT3Mcp ? orchestrationInstructions(hasDeviceTools) : undefined;
}

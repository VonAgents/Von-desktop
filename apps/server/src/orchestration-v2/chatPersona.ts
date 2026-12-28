import type { NotebookKind } from "@von/contracts";
import {
  CHAT_MODE_SYSTEM_PROMPT,
  DEEP_THINKING_CHAT_PROMPT,
} from "@von/provider-core/server/orchestrationInstructions";

/**
 * Mode-aware persona instructions for Chat ("chat" projects / notebooks) vs Code ("code" projects).
 *
 * Code prompts are returned unchanged, byte for byte. Chat receives a warm, welcoming,
 * research-capable conversational prompt and omits all coding-harness instructions.
 */
export const CHAT_PERSONA_PREAMBLE = CHAT_MODE_SYSTEM_PROMPT;

export function normalizeProjectKind(kind: NotebookKind | null | undefined): NotebookKind {
  return kind === "chat" ? "chat" : "code";
}

export function isChatProjectKind(kind: NotebookKind | null | undefined): boolean {
  return normalizeProjectKind(kind) === "chat";
}

/**
 * Resolves the turn system prompt for a project kind.
 *
 * - `"code"` (or absent): returns `codePrompt` unchanged, byte for byte.
 * - `"chat"`: returns the warm plain-language chat persona and omits `codePrompt`
 *   (and any coding-harness instructions inside it).
 */
export function buildTurnSystemPrompt(input: {
  readonly projectKind: NotebookKind | null | undefined;
  readonly codePrompt: string;
  readonly extraAppend?: ReadonlyArray<string>;
}): string {
  if (!isChatProjectKind(input.projectKind)) {
    return input.codePrompt;
  }
  const extras = (input.extraAppend ?? []).filter((part) => part.trim().length > 0);
  return extras.length === 0
    ? CHAT_PERSONA_PREAMBLE
    : [CHAT_PERSONA_PREAMBLE, ...extras].join("\n\n");
}

/**
 * Inline turn preamble injected ahead of user text for providers whose system prompt cannot be
 * replaced directly (such as ACP or external adapters).
 *
 * Returns `""` for `"code"` projects, slash commands, and system messages so Code turns stay
 * unchanged byte for byte.
 */
export function buildTurnPromptPreamble(input: {
  readonly projectKind: NotebookKind | null | undefined;
  readonly isSlashCommand?: boolean;
  readonly isSystemMessage?: boolean;
  readonly deepThinking?: boolean;
}): string {
  if (
    !isChatProjectKind(input.projectKind) ||
    input.isSlashCommand === true ||
    input.isSystemMessage === true
  ) {
    return "";
  }
  const body =
    input.deepThinking === true
      ? `${CHAT_PERSONA_PREAMBLE}\n\n${DEEP_THINKING_CHAT_PROMPT}`
      : CHAT_PERSONA_PREAMBLE;
  return `<conversation_persona>\n${body}\n</conversation_persona>`;
}

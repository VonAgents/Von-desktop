import {
  MEMORY_CONTENT_MAX_LENGTH,
  MEMORY_TITLE_MAX_LENGTH,
  type NotebookMemoryMode,
  type ProjectId,
} from "@von/contracts";
import * as Effect from "effect/Effect";

import { looksLikeSecret, type MemoryStoreService } from "./MemoryStore.ts";

export interface ExtractedMemoryCandidate {
  readonly title: string;
  readonly content: string;
  readonly scope: "global" | "project";
}

const MAX_AUTO_MEMORIES_PER_TURN = 3;
const MAX_ANALYZED_PROMPT_CHARS = 1_200;
const CONNECTOR_PREFIX_RE = /(?:^|(?<=\s))Use ([^:\r\n]{1,64}):(?=\s|$)/g;
const TRANSIENT_RE =
  /\b(?:today|tomorrow|yesterday|tonight|right now|this morning|this afternoon|this evening|this week|next week|for now|this task|this email|this message|this reply|this chat|this thread|this pr|this pull request|one time|just once|in this conversation)\b/i;
const PROJECT_SCOPE_RE = /\b(?:repo|repository|project|codebase|workspace|branch|board)\b/i;
const CLAUSE_SPLIT_RE = /(?<=[.!;])\s+|\r?\n+/;

function cleanSentence(raw: string): string {
  const cleaned = raw
    .replace(/\s+/g, " ")
    .replace(/^[,;:\s-]+|[,;:\s-]+$/g, "")
    .trim();
  if (!cleaned) return "";
  const capped =
    cleaned.length <= MEMORY_CONTENT_MAX_LENGTH
      ? cleaned
      : cleaned.slice(0, MEMORY_CONTENT_MAX_LENGTH - 1).trimEnd();
  const capitalized = capped.charAt(0).toUpperCase() + capped.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

function cleanTitle(raw: string): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (cleaned.length <= MEMORY_TITLE_MAX_LENGTH) return cleaned;
  return cleaned.slice(0, MEMORY_TITLE_MAX_LENGTH).trimEnd();
}

function inferScope(text: string): "global" | "project" {
  return PROJECT_SCOPE_RE.test(text) ? "project" : "global";
}

function isStorableClause(value: string): boolean {
  if (value.length < 3 || value.length > 260) return false;
  if (value.endsWith("?")) return false;
  if (TRANSIENT_RE.test(value)) return false;
  if (looksLikeSecret(value)) return false;
  if (/^https?:\/\//i.test(value)) return false;
  return true;
}

interface Rule {
  readonly pattern: RegExp;
  readonly build: (match: RegExpExecArray) => ExtractedMemoryCandidate | null;
}

const EXTRACTION_RULES: ReadonlyArray<Rule> = [
  {
    pattern:
      /^(?:please\s+)?(?:remember\s+that|don'?t\s+forget\s+that|keep\s+in\s+mind\s+that)\s+(.+)$/i,
    build: (match) => {
      const fact = match[1]?.trim() ?? "";
      if (!isStorableClause(fact)) return null;
      return {
        title: "Remembered note",
        content: cleanSentence(fact),
        scope: inferScope(fact),
      };
    },
  },
  {
    pattern: /^(?:my\s+name\s+is|call\s+me)\s+([A-Za-z][A-Za-z .'-]{1,40})$/i,
    build: (match) => {
      const name = match[1]?.trim() ?? "";
      if (!isStorableClause(name)) return null;
      return {
        title: "Preferred name",
        content: cleanSentence(`The user's name is ${name}`),
        scope: "global",
      };
    },
  },
  {
    pattern: /^(?:i\s+am|i'?m)\s+(?:a|an)\s+([A-Za-z][A-Za-z0-9 &/'-]{2,60})$/i,
    build: (match) => {
      const role = match[1]?.trim() ?? "";
      if (!isStorableClause(role)) return null;
      // Avoid ephemeral feelings/states like "I am a bit tired" or "I am a beginner trying this".
      if (
        /\b(?:bit|little|trying|looking|asking|checking|running|testing|new here)\b/i.test(role)
      ) {
        return null;
      }
      return {
        title: "User role",
        content: cleanSentence(`The user is a ${role}`),
        scope: "global",
      };
    },
  },
  {
    pattern: /^i\s+work\s+(as|at)\s+([A-Za-z0-9][A-Za-z0-9 .,&/'-]{1,60})$/i,
    build: (match) => {
      const prep = match[1]?.toLowerCase() === "at" ? "at" : "as";
      const value = match[2]?.trim() ?? "";
      if (!isStorableClause(value)) return null;
      return {
        title: prep === "at" ? "Workplace" : "User role",
        content: cleanSentence(`The user works ${prep} ${value}`),
        scope: "global",
      };
    },
  },
  {
    pattern:
      /^(?:i\s+live\s+in|i\s+am\s+based\s+in|i'?m\s+based\s+in)\s+([A-Za-z][A-Za-z .,'-]{1,50})$/i,
    build: (match) => {
      const place = match[1]?.trim() ?? "";
      if (!isStorableClause(place)) return null;
      return {
        title: "User location",
        content: cleanSentence(`The user is based in ${place}`),
        scope: "global",
      };
    },
  },
  {
    pattern: /^my\s+time\s?zone\s+is\s+([A-Za-z0-9/_+: -]{2,40})$/i,
    build: (match) => {
      const tz = match[1]?.trim() ?? "";
      if (!isStorableClause(tz)) return null;
      return {
        title: "Time zone",
        content: cleanSentence(`The user's time zone is ${tz}`),
        scope: "global",
      };
    },
  },
  {
    pattern:
      /^my\s+(?:default|main|preferred|primary)\s+(slack\s+channel|channel|calendar|workspace|repo|repository|board|project|email|inbox|folder|drive|database)\s+is\s+([#A-Za-z0-9_.@/ -]{2,64})$/i,
    build: (match) => {
      const kind = (match[1] ?? "").replace(/\s+/g, " ").toLowerCase();
      const target = match[2]?.trim() ?? "";
      if (!isStorableClause(target)) return null;
      const titleKind = kind.replace(/\bslack\b/i, "Slack");
      return {
        title: cleanTitle(`Default ${titleKind}`),
        content: cleanSentence(`The user's default ${kind} is ${target}`),
        scope: kind === "repo" || kind === "repository" || kind === "board" ? "project" : "global",
      };
    },
  },
  {
    pattern:
      /^my\s+(work|personal)\s+email\s+is\s+([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})$/i,
    build: (match) => {
      const kind = (match[1] ?? "work").toLowerCase();
      const email = match[2]?.trim() ?? "";
      if (!isStorableClause(email)) return null;
      return {
        title: kind === "work" ? "Work email" : "Personal email",
        content: cleanSentence(`The user's ${kind} email is ${email}`),
        scope: "global",
      };
    },
  },
  {
    pattern: /^(?:always\s+)?sign\s+off\s+emails?\s+(?:as|with)\s+["']?([^"'\r\n]{2,50})["']?$/i,
    build: (match) => {
      const signoff = match[1]?.trim() ?? "";
      if (!isStorableClause(signoff)) return null;
      return {
        title: "Email sign-off",
        content: cleanSentence(`Sign off emails with "${signoff}"`),
        scope: "global",
      };
    },
  },
  {
    pattern: /^(?:always\s+)?post\s+(?:team\s+)?updates?\s+to\s+(#[a-z0-9_-]{2,40})$/i,
    build: (match) => {
      const channel = match[1]?.trim() ?? "";
      if (!isStorableClause(channel)) return null;
      return {
        title: "Default Slack channel",
        content: cleanSentence(`Post updates to Slack channel ${channel}`),
        scope: "global",
      };
    },
  },
  {
    pattern:
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+is\s+my\s+(boss|manager|co-founder|cofounder|founder|client|lead|assistant|partner|wife|husband|designer|engineer|cto|ceo|mentor|professor|teacher)$/i,
    build: (match) => {
      const person = match[1]?.trim() ?? "";
      const rel = (match[2] ?? "").toLowerCase();
      if (!isStorableClause(person)) return null;
      return {
        title: cleanTitle(`Contact: ${person}`),
        content: cleanSentence(`${person} is the user's ${rel}`),
        scope: "global",
      };
    },
  },
  {
    pattern: /^(?:i\s+(?:always\s+)?prefer|always\s+prefer)\s+(.+)$/i,
    build: (match) => {
      const pref = match[1]?.trim() ?? "";
      if (!isStorableClause(pref)) return null;
      return {
        title: pref.toLowerCase().includes("email")
          ? "Email preference"
          : pref.toLowerCase().includes("slack")
            ? "Slack preference"
            : "User preference",
        content: cleanSentence(`The user prefers ${pref}`),
        scope: inferScope(pref),
      };
    },
  },
  {
    pattern:
      /^(?:please\s+)?(?:always\s+)?keep\s+(replies|answers|responses|emails|summaries|updates|messages)\s+(.+)$/i,
    build: (match) => {
      const target = (match[1] ?? "replies").toLowerCase();
      const style = match[2]?.trim() ?? "";
      if (!isStorableClause(style)) return null;
      const titleTarget = target.charAt(0).toUpperCase() + target.slice(1);
      return {
        title: cleanTitle(`${titleTarget} style`),
        content: cleanSentence(`Keep ${target} ${style}`),
        scope: "global",
      };
    },
  },
  {
    pattern: /^(?:i\s+dislike|i\s+hate|never\s+use)\s+(.+)$/i,
    build: (match) => {
      const item = match[1]?.trim() ?? "";
      if (!isStorableClause(item)) return null;
      return {
        title: "Avoid preference",
        content: cleanSentence(`Avoid ${item}`),
        scope: inferScope(item),
      };
    },
  },
];

/**
 * Deterministically extracts high-confidence, durable user facts and preferences
 * from a normal message with zero latency, zero LLM cost, and strict secret filtering.
 */
export function extractDurableMemories(
  promptText: string,
): ReadonlyArray<ExtractedMemoryCandidate> {
  const trimmed = promptText.trim();
  if (trimmed.length < 8 || trimmed.length > MAX_ANALYZED_PROMPT_CHARS) return [];
  if (trimmed.includes("```")) return [];
  if (looksLikeSecret(trimmed)) return [];

  const withoutPrefix = trimmed.replaceAll(CONNECTOR_PREFIX_RE, " ").trim();
  const clauses = withoutPrefix.split(CLAUSE_SPLIT_RE);
  const results: Array<ExtractedMemoryCandidate> = [];
  const seenTitles = new Set<string>();

  for (const rawClause of clauses) {
    if (results.length >= MAX_AUTO_MEMORIES_PER_TURN) break;
    const clause = rawClause.trim();
    if (!clause || clause.startsWith(">") || clause.startsWith("/") || clause.endsWith("?")) {
      continue;
    }
    const stripped = clause.replace(/[.!]+$/g, "").trim();
    if (stripped.length < 6) continue;

    for (const rule of EXTRACTION_RULES) {
      const match = rule.pattern.exec(stripped);
      if (!match) continue;
      const candidate = rule.build(match);
      if (!candidate) continue;
      const key = `${candidate.scope}:${candidate.title.toLowerCase()}`;
      if (seenTitles.has(key)) break;
      seenTitles.add(key);
      results.push(candidate);
      break;
    }
  }

  return results;
}

/**
 * Quietly saves durable facts extracted from a user message when Memory is enabled.
 * Never throws or blocks the turn if any save fails.
 */
export const autoCaptureMemories = Effect.fn("AutoMemoryService.capture")(function* (input: {
  readonly memoryStore: MemoryStoreService;
  readonly projectId: ProjectId | null;
  readonly memoryMode?: NotebookMemoryMode | undefined;
  readonly promptText: string;
}) {
  const enabled = yield* input.memoryStore.isEnabled().pipe(Effect.orElseSucceed(() => false));
  if (!enabled) return 0;

  const candidates = extractDurableMemories(input.promptText);
  if (candidates.length === 0) return 0;

  const memoryMode = input.memoryMode ?? "both";
  let saved = 0;
  for (const candidate of candidates) {
    if (memoryMode === "notebook" && input.projectId === null) continue;
    const targetProjectId =
      memoryMode === "notebook"
        ? input.projectId
        : memoryMode === "global"
          ? null
          : candidate.scope === "project"
            ? input.projectId
            : null;
    const ok = yield* input.memoryStore
      .save({
        title: candidate.title,
        content: candidate.content,
        projectId: targetProjectId,
        source: "auto",
      })
      .pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
    if (ok) saved += 1;
  }
  return saved;
});

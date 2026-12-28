// @effect-diagnostics-next-line nodeBuiltinImport:off -- Memory rows need fresh UUID primary keys.
import * as NodeCrypto from "node:crypto";

import {
  type IsoDateTime,
  MEMORY_CONTENT_MAX_LENGTH,
  MEMORY_RECALL_LIMIT,
  MEMORY_STALE_DAYS,
  MEMORY_TITLE_MAX_LENGTH,
  type MemoryEntry,
  type MemoryId,
  type MemorySource,
  type NotebookMemoryMode,
  type ProjectId,
} from "@von/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

const ENABLED_SETTING_KEY = "memory.enabled";

interface MemoryRow {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly project_id: string | null;
  readonly pinned: number;
  readonly source: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_used_at: string | null;
}

export class MemoryStoreError extends Schema.TaggedError<
  MemoryStoreError,
  { readonly brand: unique symbol }
>()("MemoryStoreError", {
  operation: Schema.String,
  message: Schema.String,
  cause: Schema.optional(Schema.Unknown),
}) {}

export interface MemoryStoreSaveInput {
  readonly id?: MemoryId | undefined;
  readonly title: string;
  readonly content: string;
  readonly projectId?: ProjectId | null | undefined;
  readonly pinned?: boolean | undefined;
  readonly source?: MemorySource | undefined;
}

export interface MemoryStoreSaveResult {
  readonly memory: MemoryEntry;
  readonly created: boolean;
}

export interface MemoryStoreService {
  readonly isEnabled: () => Effect.Effect<boolean, MemoryStoreError>;
  readonly setEnabled: (enabled: boolean) => Effect.Effect<boolean, MemoryStoreError>;
  readonly list: (input?: {
    readonly projectId?: ProjectId | null | undefined;
    readonly memoryMode?: NotebookMemoryMode | undefined;
    readonly query?: string | undefined;
  }) => Effect.Effect<ReadonlyArray<MemoryEntry>, MemoryStoreError>;
  readonly search: (input?: {
    readonly projectId?: ProjectId | null | undefined;
    readonly query?: string | undefined;
    readonly limit?: number | undefined;
  }) => Effect.Effect<ReadonlyArray<MemoryEntry>, MemoryStoreError>;
  readonly save: (
    input: MemoryStoreSaveInput,
  ) => Effect.Effect<MemoryStoreSaveResult, MemoryStoreError>;
  readonly remove: (id: MemoryId) => Effect.Effect<boolean, MemoryStoreError>;
  readonly clear: () => Effect.Effect<number, MemoryStoreError>;
  readonly renderContext: (input: {
    readonly projectId: ProjectId | null;
    readonly memoryMode?: NotebookMemoryMode | undefined;
    readonly promptText?: string | undefined;
    readonly activeApps?: ReadonlyArray<string> | undefined;
  }) => Effect.Effect<string, MemoryStoreError>;
}

export class MemoryStore extends Context.Service<MemoryStore, MemoryStoreService>()(
  "von/memory/MemoryStore",
) {}

const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}\b/,
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
  /\b(?:npm|pypi|hf)_[A-Za-z0-9_-]{20,}\b/,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^:\s/]+:[^@\s/]+@/i,
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|session[_-]?token)\s*(?:is|[:=])\s*["']?[^\s"']{6,}/i,
  /\b(?:otp|pin|passcode|ssn|cvv|cvc)\s*(?:is|[:=])\s*["']?\d{3,10}\b/i,
];

const CARD_CANDIDATE_RE = /\b(?:\d[ -]*?){13,19}\b/g;

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (doubleDigit) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

function containsCardNumber(text: string): boolean {
  for (const match of text.matchAll(CARD_CANDIDATE_RE)) {
    const raw = match[0];
    // Skip plain contiguous 13-digit epoch timestamps unless separated like a card.
    const digits = raw.replace(/\D/g, "");
    if (digits.length === 13 && !/[ -]/.test(raw) && digits.startsWith("17")) continue;
    if (passesLuhn(digits)) return true;
  }
  return false;
}

/** Blocks obvious secrets, keys, credentials, OTPs, card numbers, and passwords from memory. */
export function looksLikeSecret(text: string): boolean {
  if (SECRET_PATTERNS.some((pattern) => pattern.test(text))) return true;
  return containsCardNumber(text);
}

function normalizeText(value: string, maxLength: number): string {
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) return collapsed;
  return collapsed.slice(0, maxLength).trimEnd();
}

function normalizeTitleKey(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeContentKey(content: string): string {
  return content
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "from",
  "have",
  "will",
  "would",
  "could",
  "should",
  "about",
  "what",
  "when",
  "where",
  "which",
  "your",
  "you",
  "are",
  "was",
  "were",
  "been",
  "into",
  "than",
  "then",
  "them",
  "they",
  "just",
  "like",
  "also",
  "very",
  "some",
  "more",
  "here",
  "there",
  "please",
  "user",
  "prefers",
  "always",
]);

const CONCEPT_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  [
    "email",
    "emails",
    "mail",
    "mails",
    "inbox",
    "gmail",
    "outlook",
    "message",
    "messages",
    "reply",
    "replies",
    "draft",
    "drafts",
    "newsletter",
    "sender",
    "signoff",
    "signature",
  ],
  [
    "calendar",
    "googlecalendar",
    "schedule",
    "meeting",
    "meetings",
    "event",
    "events",
    "appointment",
    "call",
    "calls",
    "zoom",
    "googlemeet",
    "calendly",
    "cal",
    "availability",
    "slot",
    "standup",
    "timezone",
  ],
  [
    "slack",
    "discord",
    "teams",
    "whatsapp",
    "channel",
    "channels",
    "thread",
    "post",
    "update",
    "updates",
    "announcement",
    "chat",
  ],
  [
    "task",
    "tasks",
    "todo",
    "todos",
    "todoist",
    "linear",
    "jira",
    "asana",
    "trello",
    "clickup",
    "monday",
    "issue",
    "issues",
    "ticket",
    "tickets",
    "bug",
    "backlog",
    "sprint",
    "board",
  ],
  [
    "doc",
    "docs",
    "googledocs",
    "document",
    "notion",
    "confluence",
    "page",
    "pages",
    "wiki",
    "drive",
    "googledrive",
    "dropbox",
    "onedrive",
    "box",
    "file",
    "files",
    "folder",
    "pdf",
  ],
  [
    "sheet",
    "sheets",
    "googlesheets",
    "excel",
    "spreadsheet",
    "airtable",
    "table",
    "database",
    "sql",
    "supabase",
    "bigquery",
  ],
  [
    "github",
    "gitlab",
    "bitbucket",
    "repo",
    "repository",
    "code",
    "deploy",
    "sentry",
    "error",
    "incident",
    "pagerduty",
    "branch",
  ],
  [
    "hubspot",
    "salesforce",
    "pipedrive",
    "attio",
    "crm",
    "lead",
    "leads",
    "contact",
    "contacts",
    "deal",
    "deals",
    "pipeline",
    "client",
    "clients",
    "customer",
    "prospect",
  ],
  [
    "zendesk",
    "intercom",
    "support",
    "stripe",
    "quickbooks",
    "freshbooks",
    "invoice",
    "invoices",
    "payment",
    "payments",
    "billing",
    "subscription",
  ],
  [
    "tone",
    "style",
    "format",
    "short",
    "brief",
    "concise",
    "bullet",
    "bullets",
    "summary",
    "summarize",
    "casual",
    "formal",
    "plain",
    "jargon",
    "length",
    "answer",
    "answers",
  ],
  [
    "boss",
    "manager",
    "lead",
    "vip",
    "founder",
    "cofounder",
    "partner",
    "colleague",
    "teammate",
    "urgent",
    "important",
    "priority",
    "assistant",
  ],
  ["live", "lives", "based", "city", "country", "location", "timezone", "zone", "hours"],
];

const TOKEN_TO_CONCEPTS: ReadonlyMap<string, ReadonlyArray<number>> = (() => {
  const map = new Map<string, Array<number>>();
  CONCEPT_GROUPS.forEach((group, groupIndex) => {
    for (const token of group) {
      const existing = map.get(token);
      if (existing) existing.push(groupIndex);
      else map.set(token, [groupIndex]);
    }
  });
  return map;
})();

function stemToken(token: string): string {
  if (token.startsWith("#") || token.length <= 4) return token;
  if (token.endsWith("ies") && token.length > 5) return `${token.slice(0, -3)}y`;
  if (token.endsWith("es") && token.length > 5) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function extractKeywords(text: string): Set<string> {
  const words = text.toLowerCase().match(/#[a-z0-9_-]{2,}|[a-z0-9]{3,}/g) ?? [];
  const result = new Set<string>();
  for (const word of words) {
    if (!STOP_WORDS.has(word)) result.add(word);
  }
  return result;
}

function extractConceptIds(keywords: ReadonlySet<string>): Set<number> {
  const concepts = new Set<number>();
  for (const word of keywords) {
    const direct = TOKEN_TO_CONCEPTS.get(word);
    if (direct) {
      for (const id of direct) concepts.add(id);
    }
    const stemmed = stemToken(word);
    if (stemmed !== word) {
      const byStem = TOKEN_TO_CONCEPTS.get(stemmed);
      if (byStem) {
        for (const id of byStem) concepts.add(id);
      }
    }
  }
  return concepts;
}

function tokenSetJaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) {
    if (b.has(token)) shared += 1;
  }
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
}

function relevanceScore(
  entry: MemoryEntry,
  promptKeywords: ReadonlySet<string>,
  promptConcepts: ReadonlySet<number>,
  activeAppTokens: ReadonlySet<string>,
  activeAppConcepts: ReadonlySet<number>,
): number {
  const titleTokens = extractKeywords(entry.title);
  const contentTokens = extractKeywords(entry.content);
  const allTokens = new Set<string>([...titleTokens, ...contentTokens]);
  const titleStems = new Set([...titleTokens].map(stemToken));
  const contentStems = new Set([...contentTokens].map(stemToken));
  const entryConcepts = extractConceptIds(allTokens);

  let score = 0;
  for (const word of promptKeywords) {
    const stem = stemToken(word);
    if (titleTokens.has(word) || titleStems.has(stem)) score += 3;
    else if (contentTokens.has(word) || contentStems.has(stem)) score += 1;
  }
  for (const conceptId of promptConcepts) {
    if (entryConcepts.has(conceptId)) score += 2;
  }
  for (const appToken of activeAppTokens) {
    if (allTokens.has(appToken)) score += 5;
  }
  for (const conceptId of activeAppConcepts) {
    if (entryConcepts.has(conceptId)) score += 2;
  }
  return score;
}

function buildActiveAppSignals(activeApps: ReadonlyArray<string> | undefined): {
  readonly tokens: Set<string>;
  readonly concepts: Set<number>;
} {
  const tokens = new Set<string>();
  if (!activeApps || activeApps.length === 0) {
    return { tokens, concepts: new Set<number>() };
  }
  for (const app of activeApps) {
    const lower = app.trim().toLowerCase();
    if (!lower) continue;
    tokens.add(lower);
    const compact = lower.replace(/[\s_.-]+/g, "");
    if (compact.length >= 3) tokens.add(compact);
    for (const part of extractKeywords(lower)) {
      tokens.add(part);
    }
  }
  return { tokens, concepts: extractConceptIds(tokens) };
}

function rowToEntry(row: MemoryRow): MemoryEntry {
  return {
    id: row.id as MemoryId,
    title: row.title,
    content: row.content,
    projectId: row.project_id as ProjectId | null,
    pinned: row.pinned === 1,
    source: row.source === "auto" ? "auto" : "user",
    createdAt: row.created_at as IsoDateTime,
    updatedAt: row.updated_at as IsoDateTime,
    lastUsedAt: row.last_used_at as IsoDateTime | null,
  };
}

function mapSqlError(operation: string) {
  return (cause: unknown) =>
    new MemoryStoreError({
      operation,
      message: cause instanceof Error ? cause.message : `Memory store '${operation}' failed.`,
      cause,
    });
}

/** Formats recalled entries as a compact notebook block for turn context. */
export function formatMemoryRecallBlock(entries: ReadonlyArray<MemoryEntry>): string {
  if (entries.length === 0) return "";
  const lines = entries.map((entry) => `- **${entry.title}**: ${entry.content}`);
  return [
    "Saved memory (durable notes from earlier conversations; follow the user's latest message if anything conflicts):",
    ...lines,
  ].join("\n");
}

export const make: Effect.Effect<MemoryStoreService, never, SqlClient.SqlClient> = Effect.gen(
  function* () {
    const sql = yield* SqlClient.SqlClient;

    const nowIso = Effect.map(DateTime.now, (now) => DateTime.formatIso(now) as IsoDateTime);

    const pruneStale = (now: DateTime.DateTime) => {
      const cutoffIso = DateTime.formatIso(DateTime.subtract(now, { days: MEMORY_STALE_DAYS }));
      return sql`
        DELETE FROM memories
        WHERE source = 'auto'
          AND pinned = 0
          AND COALESCE(last_used_at, updated_at) < ${cutoffIso}
      `.pipe(Effect.ignore);
    };

    const isEnabled: MemoryStoreService["isEnabled"] = () =>
      sql<{ readonly value: string }>`
        SELECT value FROM memory_settings WHERE key = ${ENABLED_SETTING_KEY} LIMIT 1
      `.pipe(
        Effect.map((rows) => {
          const raw = rows[0]?.value;
          if (raw === undefined) return true;
          return raw !== "false" && raw !== "0";
        }),
        Effect.mapError(mapSqlError("isEnabled")),
      );

    const setEnabled: MemoryStoreService["setEnabled"] = (enabled) =>
      sql`
        INSERT INTO memory_settings (key, value)
        VALUES (${ENABLED_SETTING_KEY}, ${enabled ? "true" : "false"})
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `.pipe(Effect.as(enabled), Effect.mapError(mapSqlError("setEnabled")));

    const list: MemoryStoreService["list"] = Effect.fn("MemoryStore.list")(function* (input) {
      const now = yield* DateTime.now;
      yield* pruneStale(now);

      const memoryMode = input?.memoryMode ?? "both";
      const rows =
        input?.projectId === undefined
          ? yield* sql<MemoryRow>`
              SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
              FROM memories
              ORDER BY pinned DESC, updated_at DESC
            `.pipe(Effect.mapError(mapSqlError("list")))
          : input.projectId === null
            ? memoryMode === "notebook"
              ? []
              : yield* sql<MemoryRow>`
                  SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
                  FROM memories
                  WHERE project_id IS NULL
                  ORDER BY pinned DESC, updated_at DESC
                `.pipe(Effect.mapError(mapSqlError("list")))
            : memoryMode === "notebook"
              ? yield* sql<MemoryRow>`
                  SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
                  FROM memories
                  WHERE project_id = ${input.projectId}
                  ORDER BY pinned DESC, updated_at DESC
                `.pipe(Effect.mapError(mapSqlError("list")))
              : memoryMode === "global"
                ? yield* sql<MemoryRow>`
                    SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
                    FROM memories
                    WHERE project_id IS NULL
                    ORDER BY pinned DESC, updated_at DESC
                  `.pipe(Effect.mapError(mapSqlError("list")))
                : yield* sql<MemoryRow>`
                    SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
                    FROM memories
                    WHERE project_id IS NULL OR project_id = ${input.projectId}
                    ORDER BY pinned DESC, updated_at DESC
                  `.pipe(Effect.mapError(mapSqlError("list")));

      const entries = rows.map(rowToEntry);
      const query = input?.query?.trim().toLowerCase() ?? "";
      if (!query) return entries;
      return entries.filter(
        (entry) =>
          entry.title.toLowerCase().includes(query) || entry.content.toLowerCase().includes(query),
      );
    });

    const search: MemoryStoreService["search"] = Effect.fn("MemoryStore.search")(function* (input) {
      const limit = Math.max(1, Math.min(50, input?.limit ?? MEMORY_RECALL_LIMIT));
      const all = yield* list(
        input?.projectId === undefined ? undefined : { projectId: input.projectId },
      );
      const query = input?.query?.trim() ?? "";
      if (!query) return all.slice(0, limit);

      const keywords = extractKeywords(query);
      const concepts = extractConceptIds(keywords);
      const emptyTokens = new Set<string>();
      const emptyConcepts = new Set<number>();
      const lowered = query.toLowerCase();
      const scored = all
        .map((entry) => {
          const titleMatch = entry.title.toLowerCase().includes(lowered) ? 4 : 0;
          const contentMatch = entry.content.toLowerCase().includes(lowered) ? 2 : 0;
          const score =
            titleMatch +
            contentMatch +
            relevanceScore(entry, keywords, concepts, emptyTokens, emptyConcepts);
          return { entry, score };
        })
        .filter((item) => item.score > 0)
        .toSorted((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (a.entry.pinned !== b.entry.pinned) return a.entry.pinned ? -1 : 1;
          return b.entry.updatedAt.localeCompare(a.entry.updatedAt);
        });
      return scored.slice(0, limit).map((item) => item.entry);
    });

    const save: MemoryStoreService["save"] = Effect.fn("MemoryStore.save")(function* (input) {
      const title = normalizeText(input.title, MEMORY_TITLE_MAX_LENGTH);
      const content = normalizeText(input.content, MEMORY_CONTENT_MAX_LENGTH);
      if (!title) {
        return yield* new MemoryStoreError({
          operation: "save",
          message: "Title cannot be empty.",
        });
      }
      if (!content) {
        return yield* new MemoryStoreError({
          operation: "save",
          message: "Memory cannot be empty.",
        });
      }
      if (looksLikeSecret(title) || looksLikeSecret(content)) {
        return yield* new MemoryStoreError({
          operation: "save",
          message: "Memory cannot contain secrets, keys, or passwords.",
        });
      }

      const now = yield* nowIso;
      const source: MemorySource = input.source ?? "user";
      const projectId: ProjectId | null = input.projectId ?? null;

      // 1. Update explicitly by id if provided and present.
      if (input.id !== undefined) {
        const existingRows = yield* sql<MemoryRow>`
          SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
          FROM memories
          WHERE id = ${input.id}
          LIMIT 1
        `.pipe(Effect.mapError(mapSqlError("save")));
        const existing = existingRows[0];
        if (existing) {
          const nextPinned = input.pinned ?? existing.pinned === 1;
          const nextProjectId = input.projectId === undefined ? existing.project_id : projectId;
          const nextSource: MemorySource =
            source === "user" ? "user" : existing.source === "user" ? "user" : "auto";
          yield* sql`
            UPDATE memories
            SET title = ${title},
                content = ${content},
                project_id = ${nextProjectId},
                pinned = ${nextPinned ? 1 : 0},
                source = ${nextSource},
                updated_at = ${now}
            WHERE id = ${existing.id}
          `.pipe(Effect.mapError(mapSqlError("save")));
          return {
            created: false,
            memory: rowToEntry({
              ...existing,
              title,
              content,
              project_id: nextProjectId,
              pinned: nextPinned ? 1 : 0,
              source: nextSource,
              updated_at: now,
            }),
          };
        }
      }

      // 2. Deduplicate / update in place by normalized title or near-duplicate content within scope.
      const scopeRows =
        projectId === null
          ? yield* sql<MemoryRow>`
              SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
              FROM memories
              WHERE project_id IS NULL
            `.pipe(Effect.mapError(mapSqlError("save")))
          : yield* sql<MemoryRow>`
              SELECT id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at
              FROM memories
              WHERE project_id = ${projectId}
            `.pipe(Effect.mapError(mapSqlError("save")));

      const titleKey = normalizeTitleKey(title);
      const contentKey = normalizeContentKey(content);
      const incomingTokens = new Set([...extractKeywords(`${title} ${content}`)].map(stemToken));
      let match = scopeRows.find((row) => normalizeTitleKey(row.title) === titleKey);
      if (!match && contentKey.length > 0) {
        match = scopeRows.find((row) => normalizeContentKey(row.content) === contentKey);
      }
      if (!match && source === "auto" && incomingTokens.size >= 3) {
        let bestSimilarity = 0;
        for (const row of scopeRows) {
          // Never fuzzily overwrite user-written or pinned entries with auto captures.
          if (row.source === "user" || row.pinned === 1) continue;
          const existingTokens = new Set(
            [...extractKeywords(`${row.title} ${row.content}`)].map(stemToken),
          );
          if (existingTokens.size < 3) continue;
          const similarity = tokenSetJaccard(incomingTokens, existingTokens);
          if (similarity >= 0.68 && similarity > bestSimilarity) {
            bestSimilarity = similarity;
            match = row;
          }
        }
      }
      if (match) {
        const nextPinned = input.pinned ?? match.pinned === 1;
        const nextSource: MemorySource =
          source === "user" ? "user" : match.source === "user" ? "user" : "auto";
        const nextTitle = match.source === "user" && source === "auto" ? match.title : title;
        yield* sql`
          UPDATE memories
          SET title = ${nextTitle},
              content = ${content},
              pinned = ${nextPinned ? 1 : 0},
              source = ${nextSource},
              updated_at = ${now}
          WHERE id = ${match.id}
        `.pipe(Effect.mapError(mapSqlError("save")));
        return {
          created: false,
          memory: rowToEntry({
            ...match,
            title: nextTitle,
            content,
            pinned: nextPinned ? 1 : 0,
            source: nextSource,
            updated_at: now,
          }),
        };
      }

      // 3. Insert a brand-new row.
      const id = NodeCrypto.randomUUID() as MemoryId;
      const pinned = input.pinned ?? false;
      yield* sql`
        INSERT INTO memories (id, title, content, project_id, pinned, source, created_at, updated_at, last_used_at)
        VALUES (${id}, ${title}, ${content}, ${projectId}, ${pinned ? 1 : 0}, ${source}, ${now}, ${now}, NULL)
      `.pipe(Effect.mapError(mapSqlError("save")));

      return {
        created: true,
        memory: {
          id,
          title,
          content,
          projectId,
          pinned,
          source,
          createdAt: now,
          updatedAt: now,
          lastUsedAt: null,
        },
      };
    });

    const remove: MemoryStoreService["remove"] = (id) =>
      sql<{ readonly id: string }>`DELETE FROM memories WHERE id = ${id} RETURNING id`.pipe(
        Effect.map((rows) => rows.length > 0),
        Effect.mapError(mapSqlError("remove")),
      );

    const clear: MemoryStoreService["clear"] = () =>
      sql<{ readonly id: string }>`DELETE FROM memories RETURNING id`.pipe(
        Effect.map((rows) => rows.length),
        Effect.mapError(mapSqlError("clear")),
      );

    const renderContext: MemoryStoreService["renderContext"] = Effect.fn(
      "MemoryStore.renderContext",
    )(function* (input) {
      const enabled = yield* isEnabled();
      if (!enabled) return "";

      const candidates = yield* list({
        projectId: input.projectId,
        ...(input.memoryMode === undefined ? {} : { memoryMode: input.memoryMode }),
      });
      if (candidates.length === 0) return "";

      const promptKeywords = extractKeywords(input.promptText ?? "");
      const promptConcepts = extractConceptIds(promptKeywords);
      const activeAppSignals = buildActiveAppSignals(input.activeApps);
      const selected = candidates
        .toSorted((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          const scoreDiff =
            relevanceScore(
              b,
              promptKeywords,
              promptConcepts,
              activeAppSignals.tokens,
              activeAppSignals.concepts,
            ) -
            relevanceScore(
              a,
              promptKeywords,
              promptConcepts,
              activeAppSignals.tokens,
              activeAppSignals.concepts,
            );
          if (scoreDiff !== 0) return scoreDiff;
          const aProject = a.projectId !== null ? 1 : 0;
          const bProject = b.projectId !== null ? 1 : 0;
          if (bProject !== aProject) return bProject - aProject;
          return b.updatedAt.localeCompare(a.updatedAt);
        })
        .slice(0, MEMORY_RECALL_LIMIT);

      const now = yield* nowIso;
      yield* Effect.forEach(
        selected,
        (entry) =>
          sql`UPDATE memories SET last_used_at = ${now} WHERE id = ${entry.id}`.pipe(Effect.ignore),
        { discard: true },
      );

      return formatMemoryRecallBlock(selected);
    });

    return {
      isEnabled,
      setEnabled,
      list,
      search,
      save,
      remove,
      clear,
      renderContext,
    };
  },
);

export const layer: Layer.Layer<MemoryStore, never, SqlClient.SqlClient> = Layer.effect(
  MemoryStore,
  make,
);

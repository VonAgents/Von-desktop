import { OrchestratorMcpFailure } from "@von/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import * as ConnectorService from "../../../connectors/ConnectorService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { ConnectorsToolkit } from "./tools.ts";

const toMcpFailure = (error: { readonly message: string }) =>
  new OrchestratorMcpFailure({
    code: "invalid_request",
    message: error.message,
  });

const ACTION_RECOVERY_ERROR_RE =
  /unknown tool|tool.*not found|invalid.*(?:action|tool|param|argument|input)|missing.*required|validation|schema|unexpected.*(?:property|field|key)|required.*(?:property|field)|not found.*tool|no such tool|could not find tool/i;
const NON_RECOVERABLE_ERROR_RE =
  /unauthori[sz]ed|forbidden|invalid api key|expired|401|403|429|rate limit|timeout|timed out|network/i;
const SELF_HEAL_TIMEOUT = Duration.millis(3_000);
const MAX_SELF_HEAL_BYTES = 2_500;

function isRecoverableActionError(message: string): boolean {
  return ACTION_RECOVERY_ERROR_RE.test(message) && !NON_RECOVERABLE_ERROR_RE.test(message);
}

function buildActionRecoveryHint(
  toolkitSlug: string,
  actionSlug: string,
  items: ReadonlyArray<{
    readonly slug: string;
    readonly name?: string | undefined;
    readonly description?: string | undefined;
    readonly input_parameters?: unknown;
  }>,
): string {
  if (items.length === 0) return "";
  const query = actionSlug.replace(/_/g, " ");
  const tokens = tokenizeQuery(query);
  const ranked =
    tokens.length === 0
      ? items
      : items
          .map((item, index) => ({
            item,
            index,
            score: scoreActionMatch(item, query, tokens),
          }))
          .sort((a, b) => b.score - a.score || a.index - b.index)
          .map((entry) => entry.item);

  const lines: Array<string> = [];
  for (const item of ranked.slice(0, 2)) {
    const compacted = JSON.stringify(compactSchema(item.input_parameters) ?? {});
    const line = `- ${item.slug}: ${compacted}`;
    if (lines.length > 0 && utf8Bytes(lines.join("\n") + line) > MAX_SELF_HEAL_BYTES) break;
    if (utf8Bytes(line) > MAX_SELF_HEAL_BYTES) {
      lines.push(`- ${item.slug}: ${trimText(item.description, 160)}`);
    } else {
      lines.push(line);
    }
  }
  if (lines.length === 0) return "";
  return `\n\nMatching valid action for "${toolkitSlug}":\n${lines.join("\n")}\nRetry \`connectors_execute\` once with the exact slug and parameters above.`;
}

const DEFAULT_ACTION_LIMIT = 5;
const MAX_ACTION_RESULTS = 8;
const ACTION_CANDIDATE_POOL = 20;
const MAX_ACTION_DESCRIPTION_CHARS = 160;
const MAX_PROP_DESCRIPTION_CHARS = 80;
const MAX_ENUM_ITEMS = 10;
const MAX_ACTIONS_RESPONSE_BYTES = 7_500;
const MAX_SCHEMA_DEPTH = 3;

function tokenizeQuery(text: string): ReadonlyArray<string> {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((token) => token.length >= 2);
}

function scoreActionMatch(
  item: {
    readonly slug: string;
    readonly name?: string | undefined;
    readonly description?: string | undefined;
  },
  query: string,
  tokens: ReadonlyArray<string>,
): number {
  if (tokens.length === 0) return 0;
  const slugLower = item.slug.toLowerCase();
  const slugWords = new Set(slugLower.split(/[^a-z0-9]+/u).filter(Boolean));
  const nameLower = (item.name ?? "").toLowerCase();
  const descLower = (item.description ?? "").toLowerCase();
  const queryLower = query.trim().toLowerCase();
  const queryUnderscore = queryLower.replace(/\s+/g, "_");
  let score = 0;

  if (queryUnderscore && slugLower.endsWith(`_${queryUnderscore}`)) score += 20;
  else if (queryUnderscore && slugLower.includes(queryUnderscore)) score += 12;
  if (queryLower && nameLower === queryLower) score += 20;
  else if (queryLower && nameLower.includes(queryLower)) score += 10;

  let slugHits = 0;
  for (const token of tokens) {
    if (slugWords.has(token)) {
      score += 6;
      slugHits += 1;
    } else if (slugLower.includes(token)) {
      score += 4;
      slugHits += 1;
    } else if (nameLower.includes(token)) {
      score += 3;
    } else if (descLower.includes(token)) {
      score += 1;
    }
  }
  if (slugHits === tokens.length) score += 8;

  // Prefer single-item core actions over secondary batch/draft/attachment variants unless requested.
  for (const noisy of ["batch", "bulk", "attachment", "draft", "label", "permission", "acl"]) {
    if (!tokens.includes(noisy) && slugWords.has(noisy)) {
      score -= 2;
    }
  }
  // Slightly prefer concise core slugs on ties (e.g. GMAIL_SEND_EMAIL over GMAIL_SEND_EMAIL_TO_THREAD).
  score -= slugWords.size * 0.1;
  return score;
}

function trimText(text: string | undefined, maxChars: number): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 3)}...`;
}

function compactSchema(value: unknown, depth = 0): unknown {
  if (depth > MAX_SCHEMA_DEPTH || value === null || typeof value !== "object") {
    return undefined;
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ENUM_ITEMS);
  }
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof record.type === "string" || Array.isArray(record.type)) {
    out.type = record.type;
  }
  if (typeof record.description === "string" && record.description.trim()) {
    out.description = trimText(record.description, MAX_PROP_DESCRIPTION_CHARS);
  }
  if (Array.isArray(record.enum)) {
    out.enum = record.enum.slice(0, MAX_ENUM_ITEMS);
  }
  if (Array.isArray(record.required)) {
    const req = record.required.filter((entry): entry is string => typeof entry === "string");
    if (req.length > 0) out.required = req;
  }
  if (record.items && typeof record.items === "object") {
    const items = compactSchema(record.items, depth + 1);
    if (items !== undefined) out.items = items;
  }
  if (
    record.properties &&
    typeof record.properties === "object" &&
    !Array.isArray(record.properties)
  ) {
    const props: Record<string, unknown> = {};
    const requiredSet = new Set(Array.isArray(out.required) ? (out.required as string[]) : []);
    const entries = Object.entries(record.properties as Record<string, unknown>);
    // Prioritize required fields first so essential arguments are always kept.
    entries.sort(([a], [b]) => Number(requiredSet.has(b)) - Number(requiredSet.has(a)));
    for (const [key, propValue] of entries.slice(0, 18)) {
      const compacted = compactSchema(propValue, depth + 1);
      if (compacted !== undefined) props[key] = compacted;
    }
    if (Object.keys(props).length > 0) out.properties = props;
  }
  return out;
}

function utf8Bytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export const layer = McpToolAccess.toLayer(ConnectorsToolkit, {
  connectors_list: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const service = yield* ConnectorService.ConnectorService;
      const result = yield* service.list.pipe(Effect.mapError(toMcpFailure));
      const needle = input.query?.trim().toLowerCase() ?? "";
      const connected = result.connectors.filter((c) => c.status === "connected");
      const filtered = input.connectedOnly
        ? connected
        : needle.length > 0
          ? result.connectors.filter(
              (c) =>
                c.name.toLowerCase().includes(needle) ||
                c.id.toLowerCase().includes(needle) ||
                c.composioToolkitSlug.toLowerCase().includes(needle),
            )
          : connected;
      const showAvailable = !input.connectedOnly && needle.length === 0;
      return {
        hasApiKey: result.hasApiKey,
        connectors: filtered.map((c) => ({
          id: c.id,
          name: c.name,
          toolkitSlug: c.composioToolkitSlug,
          status: c.status,
          permissionMode: c.permissionMode,
          accountLabel: c.accountLabel,
        })),
        ...(showAvailable
          ? {
              availableApps: result.connectors
                .filter((c) => c.status !== "connected")
                .map((c) => c.id),
            }
          : {}),
      };
    }),
  ),

  connectors_search_actions: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const service = yield* ConnectorService.ConnectorService;
      const requestedLimit = input.limit ?? DEFAULT_ACTION_LIMIT;
      const limit = Math.max(1, Math.min(MAX_ACTION_RESULTS, Math.floor(requestedLimit)));
      const fetchLimit = Math.min(ACTION_CANDIDATE_POOL, Math.max(limit * 2, 12));
      const items = yield* service
        .searchActions({
          toolkitSlug: input.toolkitSlug,
          query: input.query,
          limit: fetchLimit,
        })
        .pipe(Effect.mapError(toMcpFailure));
      const queryTokens = tokenizeQuery(input.query);
      const ranked =
        queryTokens.length === 0
          ? items
          : items
              .map((item, index) => ({
                item,
                index,
                score: scoreActionMatch(item, input.query, queryTokens),
              }))
              .sort((a, b) => b.score - a.score || a.index - b.index)
              .map((entry) => entry.item);

      const actions: Array<{
        readonly slug: string;
        readonly name: string;
        readonly description: string;
        readonly inputParameters: unknown;
      }> = [];
      for (const item of ranked) {
        if (actions.length >= limit) break;
        const candidate = {
          slug: item.slug,
          name: item.name?.trim() || item.slug,
          description: trimText(item.description, MAX_ACTION_DESCRIPTION_CHARS),
          inputParameters: compactSchema(item.input_parameters) ?? {},
        };
        if (
          actions.length > 0 &&
          utf8Bytes({ actions: [...actions, candidate] }) > MAX_ACTIONS_RESPONSE_BYTES
        ) {
          break;
        }
        actions.push(candidate);
      }
      return { actions };
    }),
  ),

  connectors_execute: McpToolAccess.writesWithCapability((input) =>
    Effect.gen(function* () {
      const service = yield* ConnectorService.ConnectorService;
      return yield* service
        .executeAction({
          connectorId: input.connectorId,
          actionSlug: input.actionSlug,
          arguments: (input.arguments ?? {}) as Record<string, unknown>,
          ...(input.confirmed !== undefined ? { bypassAskWrite: input.confirmed } : {}),
        })
        .pipe(
          Effect.catch((error) =>
            Effect.gen(function* () {
              if (!isRecoverableActionError(error.message)) {
                return yield* toMcpFailure(error);
              }
              const toolkitSlug = input.connectorId.trim().toLowerCase();
              const candidates = yield* service
                .searchActions({
                  toolkitSlug,
                  query: input.actionSlug.replace(/_/g, " "),
                  limit: 10,
                })
                .pipe(
                  Effect.timeoutOption(SELF_HEAL_TIMEOUT),
                  Effect.map((opt) => (opt._tag === "Some" ? opt.value : [])),
                  Effect.orElseSucceed(() => []),
                );
              const hint = buildActionRecoveryHint(toolkitSlug, input.actionSlug, candidates);
              return yield* new OrchestratorMcpFailure({
                code: "invalid_request",
                message: `${error.message}${hint}`,
              });
            }),
          ),
        );
    }),
  ),
});

import {
  type ConnectorCapabilitiesInput,
  type ConnectorCapabilitiesResult,
  type ConnectorCatalogItem,
  type ConnectorConnectInput,
  type ConnectorConnectResult,
  type ConnectorConnectionStatus,
  type ConnectorDisconnectInput,
  type ConnectorPermissionMode,
  type ConnectorPollInput,
  type ConnectorSearchCatalogInput,
  type ConnectorSearchCatalogResult,
  type ConnectorSetApiKeyInput,
  type ConnectorSetPermissionInput,
  type ConnectorsListResult,
  CustomizeRpcError,
} from "@von/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as SupabaseAuthService from "../auth/SupabaseAuthService.ts";
import * as ComposioClient from "./ComposioClient.ts";
import { CURATED_CONNECTORS, CURATED_CONNECTORS_BY_ID } from "./ConnectorCatalog.ts";

const COMPOSIO_API_KEY_SECRET = "composio_api_key";
const DEFAULT_COMPOSIO_USER_ID = "deck-code-default";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const isCustomizeRpcError = Schema.is(CustomizeRpcError);

function readEnvComposioApiKey(): string | null {
  const value = process.env.COMPOSIO_API_KEY?.trim();
  return value || null;
}

function isProxyForced(): boolean {
  return process.env.COMPOSIO_USE_PROXY === "1";
}

interface ConnectorRow {
  readonly connector_id: string;
  readonly composio_toolkit_slug: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly logo_url: string | null;
  readonly composio_account_id: string | null;
  readonly status: string;
  readonly account_label: string | null;
  readonly permission_mode: string;
  readonly last_error: string | null;
  readonly updated_at: string;
}

const WRITE_ACTION_PATTERN =
  /(?:^|_)(?:CREATE|SEND|POST|PUT|PATCH|UPDATE|DELETE|REMOVE|ARCHIVE|REPLY|COMMENT|APPEND|UPLOAD|SHARE|INVITE|CANCEL|RESOLVE|ACKNOWLEDGE|TRIGGER|PURGE|MOVE|COMPLETE|ADD|UPSERT|RUN_SQL|INVOKE|MODIFY|EDIT|INSERT|CLEAR|EMPTY|TRASH|COPY|DUPLICATE|ASSIGN|APPROVE|CLOSE|MERGE|RENAME|REVOKE|FORWARD|PUBLISH|TRANSFER|RESET|ACTIVATE|DEACTIVATE|REPLACE|SET|INITIATES|SUBMIT|REOPEN|TRANSITION|MARK|FLAG|STAR|UNSTAR|PIN|UNPIN|LOCK|UNLOCK|BAN|UNBAN|KICK|MUTE|UNMUTE|SUBSCRIBE|UNSUBSCRIBE)(?:_|$)/i;

export function isWriteActionSlug(slug: string): boolean {
  return WRITE_ACTION_PATTERN.test(slug);
}

function normalizeStatus(raw: string | undefined): ConnectorConnectionStatus {
  const upper = (raw ?? "").toUpperCase();
  if (upper === "ACTIVE" || upper === "CONNECTED") return "connected";
  if (upper === "INITIATED" || upper === "INITIALIZING" || upper === "PENDING") return "pending";
  if (upper === "FAILED" || upper === "ERROR") return "error";
  // EXPIRED usually reflects an abandoned or old OAuth link, so treat it cleanly as disconnected.
  return "disconnected";
}

function statusPriority(status: ConnectorConnectionStatus): number {
  switch (status) {
    case "connected":
      return 3;
    case "pending":
      return 2;
    case "error":
      return 1;
    case "disconnected":
      return 0;
  }
}

function accountTimestampMs(account: ComposioClient.ComposioConnectedAccountItem): number {
  const raw = account.updated_at ?? account.created_at;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function pickBestAccount(
  accounts: ReadonlyArray<ComposioClient.ComposioConnectedAccountItem>,
  preferredAccountId: string | null,
): ComposioClient.ComposioConnectedAccountItem | null {
  let best: ComposioClient.ComposioConnectedAccountItem | null = null;
  let bestPriority = -1;
  let bestTime = -1;
  for (const account of accounts) {
    const priority = statusPriority(normalizeStatus(account.status));
    const time = accountTimestampMs(account);
    if (
      best === null ||
      priority > bestPriority ||
      (priority === bestPriority && time > bestTime) ||
      (priority === bestPriority && time === bestTime && account.id === preferredAccountId)
    ) {
      best = account;
      bestPriority = priority;
      bestTime = time;
    }
  }
  return best;
}

function findCuratedConnector(identifier: string) {
  const trimmed = identifier.trim();
  if (!trimmed) return undefined;
  const direct = CURATED_CONNECTORS_BY_ID.get(trimmed);
  if (direct) return direct;
  const lower = trimmed.toLowerCase();
  const compact = lower.replace(/[\s_-]+/g, "");
  return CURATED_CONNECTORS.find((item) => {
    const idLower = item.id.toLowerCase();
    const slugLower = item.composioToolkitSlug.toLowerCase();
    return (
      idLower === lower ||
      slugLower === lower ||
      item.name.toLowerCase() === lower ||
      idLower.replace(/[\s_-]+/g, "") === compact ||
      slugLower.replace(/[\s_-]+/g, "") === compact
    );
  });
}

function normalizePermission(raw: string | undefined): ConnectorPermissionMode {
  if (raw === "read_only" || raw === "ask_write" || raw === "full_auto") return raw;
  return "ask_write";
}

function toRpcError(cause: unknown): CustomizeRpcError {
  if (isCustomizeRpcError(cause)) return cause;
  const message =
    cause && typeof cause === "object" && "message" in cause && typeof cause.message === "string"
      ? cause.message
      : String(cause);
  return new CustomizeRpcError({ message });
}

export interface ConnectorServiceShape {
  readonly list: Effect.Effect<ConnectorsListResult, CustomizeRpcError>;
  readonly setApiKey: (
    input: ConnectorSetApiKeyInput,
  ) => Effect.Effect<ConnectorsListResult, CustomizeRpcError>;
  readonly searchCatalog: (
    input: ConnectorSearchCatalogInput,
  ) => Effect.Effect<ConnectorSearchCatalogResult, CustomizeRpcError>;
  readonly connect: (
    input: ConnectorConnectInput,
  ) => Effect.Effect<ConnectorConnectResult, CustomizeRpcError>;
  readonly poll: (
    input: ConnectorPollInput,
  ) => Effect.Effect<ConnectorCatalogItem, CustomizeRpcError>;
  readonly setPermission: (
    input: ConnectorSetPermissionInput,
  ) => Effect.Effect<ConnectorCatalogItem, CustomizeRpcError>;
  readonly disconnect: (input: ConnectorDisconnectInput) => Effect.Effect<void, CustomizeRpcError>;
  readonly capabilities: (
    input: ConnectorCapabilitiesInput,
  ) => Effect.Effect<ConnectorCapabilitiesResult, CustomizeRpcError>;
  readonly searchActions: (input: {
    readonly toolkitSlug: string;
    readonly query: string;
    readonly limit?: number;
  }) => Effect.Effect<ReadonlyArray<ComposioClient.ComposioToolItem>, CustomizeRpcError>;
  readonly executeAction: (input: {
    readonly connectorId: string;
    readonly actionSlug: string;
    readonly arguments: Record<string, unknown>;
    readonly bypassAskWrite?: boolean;
  }) => Effect.Effect<
    | { readonly kind: "executed"; readonly data: unknown }
    | {
        readonly kind: "needs_auth";
        readonly connectorId: string;
        readonly name: string;
        readonly redirectUrl: string | null;
      }
    | { readonly kind: "blocked_read_only"; readonly message: string }
    | { readonly kind: "needs_confirmation"; readonly message: string },
    CustomizeRpcError
  >;
}

export class ConnectorService extends Context.Service<ConnectorService, ConnectorServiceShape>()(
  "von/connectors/ConnectorService",
) {}

const SYNC_CACHE_TTL_MS = 15_000;
const SEARCH_ACTIONS_CACHE_TTL_MS = 5 * 60_000;
const PENDING_ACCOUNT_TTL_MS = 10 * 60_000;

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const supabaseAuth = yield* SupabaseAuthService.SupabaseAuthService;
  let lastSync: { readonly userId: string; readonly atMs: number } | null = null;
  const pendingAccounts = new Map<string, { readonly accountId: string; readonly atMs: number }>();
  const authConfigCache = new Map<string, string>();
  const searchActionsCache = new Map<
    string,
    { readonly atMs: number; readonly items: ReadonlyArray<ComposioClient.ComposioToolItem> }
  >();

  const invalidateSyncCache = () => {
    lastSync = null;
  };

  const getActivePendingAccount = (key: string, nowMs: number): string | null => {
    const entry = pendingAccounts.get(key);
    if (!entry) return null;
    if (nowMs - entry.atMs >= PENDING_ACCOUNT_TTL_MS) {
      pendingAccounts.delete(key);
      return null;
    }
    return entry.accountId;
  };

  const resolveComposioAuth = Effect.gen(function* () {
    const proxyAuth = yield* supabaseAuth.getProxyAuth;
    const stored = yield* secrets
      .get(COMPOSIO_API_KEY_SECRET)
      .pipe(Effect.orElseSucceed(() => Option.none()));
    if (Option.isSome(stored)) {
      const value = textDecoder.decode(stored.value).trim();
      if (value) {
        return {
          auth: value as ComposioClient.ComposioAuth,
          userId: proxyAuth?.userId ?? DEFAULT_COMPOSIO_USER_ID,
          source: "stored" as const,
        };
      }
    }
    if (!isProxyForced()) {
      const envKey = readEnvComposioApiKey();
      if (envKey) {
        return {
          auth: envKey as ComposioClient.ComposioAuth,
          userId: proxyAuth?.userId ?? DEFAULT_COMPOSIO_USER_ID,
          source: "env" as const,
        };
      }
    }
    if (proxyAuth) {
      return {
        auth: {
          mode: "proxy",
          proxyUrl: `${proxyAuth.url}/functions/v1/composio-proxy`,
          accessToken: proxyAuth.accessToken,
          anonKey: proxyAuth.anonKey,
        } satisfies ComposioClient.ComposioProxyAuth as ComposioClient.ComposioAuth,
        userId: proxyAuth.userId,
        source: "env" as const,
      };
    }
    return {
      auth: null as ComposioClient.ComposioAuth | null,
      userId: DEFAULT_COMPOSIO_USER_ID,
      source: "none" as const,
    };
  });

  const requireComposioAuth = Effect.gen(function* () {
    const resolved = yield* resolveComposioAuth;
    if (!resolved.auth) {
      return yield* new CustomizeRpcError({
        message: "Sign in to your Von account to connect apps.",
      });
    }
    return { auth: resolved.auth, userId: resolved.userId };
  });

  const readAllRows = () =>
    sql<ConnectorRow>`
      SELECT
        connector_id,
        composio_toolkit_slug,
        name,
        description,
        category,
        logo_url,
        composio_account_id,
        status,
        account_label,
        permission_mode,
        last_error,
        updated_at
      FROM connector_connections
    `.pipe(Effect.mapError(toRpcError));

  const readRow = (connectorId: string) =>
    sql<ConnectorRow>`
      SELECT
        connector_id,
        composio_toolkit_slug,
        name,
        description,
        category,
        logo_url,
        composio_account_id,
        status,
        account_label,
        permission_mode,
        last_error,
        updated_at
      FROM connector_connections
      WHERE connector_id = ${connectorId}
      LIMIT 1
    `.pipe(
      Effect.map((rows) => rows[0] ?? null),
      Effect.mapError(toRpcError),
    );

  const upsertRow = Effect.fn("ConnectorService.upsertRow")(function* (row: {
    readonly connectorId: string;
    readonly composioToolkitSlug: string;
    readonly name: string;
    readonly description: string;
    readonly category: string;
    readonly logoUrl: string | null;
    readonly composioAccountId: string | null;
    readonly status: ConnectorConnectionStatus;
    readonly accountLabel: string | null;
    readonly permissionMode: ConnectorPermissionMode;
    readonly lastError: string | null;
  }) {
    const now = DateTime.formatIso(yield* DateTime.now);
    return yield* sql`
      INSERT INTO connector_connections (
        connector_id,
        composio_toolkit_slug,
        name,
        description,
        category,
        logo_url,
        composio_account_id,
        status,
        account_label,
        permission_mode,
        last_error,
        updated_at
      ) VALUES (
        ${row.connectorId},
        ${row.composioToolkitSlug},
        ${row.name},
        ${row.description},
        ${row.category},
        ${row.logoUrl},
        ${row.composioAccountId},
        ${row.status},
        ${row.accountLabel},
        ${row.permissionMode},
        ${row.lastError},
        ${now}
      )
      ON CONFLICT(connector_id) DO UPDATE SET
        composio_toolkit_slug = excluded.composio_toolkit_slug,
        name = excluded.name,
        description = excluded.description,
        category = excluded.category,
        logo_url = COALESCE(excluded.logo_url, connector_connections.logo_url),
        composio_account_id = excluded.composio_account_id,
        status = excluded.status,
        account_label = excluded.account_label,
        permission_mode = excluded.permission_mode,
        last_error = excluded.last_error,
        updated_at = excluded.updated_at
    `.pipe(Effect.asVoid, Effect.mapError(toRpcError));
  });

  const buildItemFromRow = (row: ConnectorRow): ConnectorCatalogItem => {
    const curated = CURATED_CONNECTORS_BY_ID.get(row.connector_id);
    const resolvedLogo = row.logo_url ?? curated?.logoUrl;
    return {
      id: row.connector_id,
      composioToolkitSlug: row.composio_toolkit_slug,
      name: curated?.name ?? row.name,
      description: curated?.description ?? row.description,
      category: curated?.category ?? (row.category as ConnectorCatalogItem["category"]) ?? "other",
      ...(resolvedLogo ? { logoUrl: resolvedLogo } : {}),
      popularActions: curated ? [...curated.popularActions] : [],
      status: normalizeStatus(row.status),
      accountLabel: row.account_label,
      composioAccountId: row.composio_account_id,
      permissionMode: normalizePermission(row.permission_mode),
      lastError: row.last_error,
    };
  };

  const syncWithComposio = Effect.fn("ConnectorService.syncWithComposio")(function* (
    auth: ComposioClient.ComposioAuth,
    userId: string,
    force = false,
  ) {
    const nowMs = yield* Clock.currentTimeMillis;
    if (
      !force &&
      lastSync &&
      lastSync.userId === userId &&
      nowMs - lastSync.atMs < SYNC_CACHE_TTL_MS
    ) {
      return;
    }
    const remoteResult = yield* ComposioClient.listConnectedAccounts(auth, userId).pipe(
      Effect.asSome,
      Effect.orElseSucceed(() =>
        Option.none<ReadonlyArray<ComposioClient.ComposioConnectedAccountItem>>(),
      ),
    );
    if (Option.isNone(remoteResult)) return;
    lastSync = { userId, atMs: nowMs };

    const grouped = new Map<string, Array<ComposioClient.ComposioConnectedAccountItem>>();
    for (const account of remoteResult.value) {
      const slug = account.toolkit?.slug?.toLowerCase();
      if (!slug) continue;
      const bucket = grouped.get(slug);
      if (bucket) bucket.push(account);
      else grouped.set(slug, [account]);
    }

    const rows = yield* readAllRows();
    const rowBySlug = new Map(rows.map((r) => [r.composio_toolkit_slug.toLowerCase(), r]));
    const seenSlugs = new Set<string>();

    for (const [slug, accounts] of grouped) {
      seenSlugs.add(slug);
      const existing = rowBySlug.get(slug);
      const curated = findCuratedConnector(slug);
      const connectorId = existing?.connector_id ?? curated?.id ?? slug;
      // Preserve an active in-flight reconnect so polling verifies the new OAuth link instead of the old account.
      if (getActivePendingAccount(connectorId, nowMs) || getActivePendingAccount(slug, nowMs)) {
        continue;
      }
      const best = pickBestAccount(accounts, existing?.composio_account_id ?? null);
      if (!best) continue;

      const normalized = normalizeStatus(best.status);
      const label = best.alias ?? best.word_id ?? null;
      const nextAccountId = normalized === "disconnected" ? null : best.id;
      const nextLabel =
        normalized === "disconnected" ? null : (label ?? existing?.account_label ?? null);
      const nextError = normalized === "error" ? `Account status: ${best.status}` : null;

      if (normalized === "disconnected" && !existing) continue;

      if (
        !existing ||
        existing.composio_account_id !== nextAccountId ||
        existing.status !== normalized ||
        existing.account_label !== nextLabel ||
        existing.last_error !== nextError
      ) {
        yield* upsertRow({
          connectorId,
          composioToolkitSlug: slug,
          name: existing?.name ?? curated?.name ?? slug,
          description: existing?.description ?? curated?.description ?? "",
          category: existing?.category ?? curated?.category ?? "other",
          logoUrl:
            existing?.logo_url ?? curated?.logoUrl ?? `https://logos.composio.dev/api/${slug}`,
          composioAccountId: nextAccountId,
          status: normalized,
          accountLabel: nextLabel,
          permissionMode: normalizePermission(existing?.permission_mode),
          lastError: nextError,
        });
      }
    }

    for (const row of rows) {
      const slug = row.composio_toolkit_slug.toLowerCase();
      if (seenSlugs.has(slug)) continue;
      if (getActivePendingAccount(row.connector_id, nowMs) || getActivePendingAccount(slug, nowMs))
        continue;
      if (row.composio_account_id !== null || row.status !== "disconnected") {
        yield* upsertRow({
          connectorId: row.connector_id,
          composioToolkitSlug: row.composio_toolkit_slug,
          name: row.name,
          description: row.description,
          category: row.category,
          logoUrl: row.logo_url,
          composioAccountId: null,
          status: "disconnected",
          accountLabel: null,
          permissionMode: normalizePermission(row.permission_mode),
          lastError: null,
        });
      }
    }
  });

  const list: ConnectorServiceShape["list"] = Effect.gen(function* () {
    const { auth, userId, source } = yield* resolveComposioAuth;
    if (auth) {
      yield* syncWithComposio(auth, userId);
    }
    const rows = yield* readAllRows();
    const rowById = new Map(rows.map((r) => [r.connector_id, r]));

    const items: Array<ConnectorCatalogItem> = [];
    const seenIds = new Set<string>();
    const seenSlugs = new Set<string>();

    for (const seed of CURATED_CONNECTORS) {
      const slug = seed.composioToolkitSlug.toLowerCase();
      seenIds.add(seed.id);
      seenSlugs.add(slug);
      const row = rowById.get(seed.id);
      if (row) {
        items.push(buildItemFromRow(row));
      } else {
        items.push({
          id: seed.id,
          composioToolkitSlug: seed.composioToolkitSlug,
          name: seed.name,
          description: seed.description,
          category: seed.category,
          logoUrl: seed.logoUrl,
          popularActions: [...seed.popularActions],
          status: "disconnected",
          accountLabel: null,
          composioAccountId: null,
          permissionMode: "ask_write",
          lastError: null,
        });
      }
    }

    for (const row of rows) {
      const slug = row.composio_toolkit_slug.toLowerCase();
      if (!seenIds.has(row.connector_id) && !seenSlugs.has(slug)) {
        if (row.status === "disconnected") continue;
        items.push(buildItemFromRow(row));
      }
    }

    return {
      hasApiKey: auth !== null,
      apiKeySource: source,
      connectors: items,
    };
  });

  const setApiKey: ConnectorServiceShape["setApiKey"] = Effect.fn("ConnectorService.setApiKey")(
    function* (input) {
      if (input.apiKey === null) {
        yield* secrets.remove(COMPOSIO_API_KEY_SECRET).pipe(Effect.mapError(toRpcError));
      } else {
        yield* ComposioClient.listToolkits(input.apiKey, { limit: 1 }).pipe(
          Effect.mapError(toRpcError),
        );
        yield* secrets
          .set(COMPOSIO_API_KEY_SECRET, textEncoder.encode(input.apiKey))
          .pipe(Effect.mapError(toRpcError));
      }
      authConfigCache.clear();
      pendingAccounts.clear();
      searchActionsCache.clear();
      invalidateSyncCache();
      return yield* list;
    },
  );

  const searchCatalog: ConnectorServiceShape["searchCatalog"] = Effect.fn(
    "ConnectorService.searchCatalog",
  )(function* (input) {
    const { auth } = yield* requireComposioAuth;
    const toolkits = yield* ComposioClient.listToolkits(auth, {
      search: input.query,
      limit: input.limit ?? 24,
    }).pipe(Effect.mapError(toRpcError));

    const rows = yield* readAllRows();
    const rowBySlug = new Map(rows.map((r) => [r.composio_toolkit_slug.toLowerCase(), r]));

    return {
      items: toolkits.map((tk) => {
        const slug = tk.slug.toLowerCase();
        const row = rowBySlug.get(slug);
        if (row) return buildItemFromRow(row);
        const curated = CURATED_CONNECTORS.find(
          (c) => c.composioToolkitSlug.toLowerCase() === slug,
        );
        const resolvedLogo = tk.meta?.logo ?? curated?.logoUrl;
        return {
          id: curated?.id ?? slug,
          composioToolkitSlug: tk.slug,
          name: curated?.name ?? tk.name,
          description: curated?.description ?? tk.meta?.description ?? "",
          category: curated?.category ?? "other",
          ...(resolvedLogo ? { logoUrl: resolvedLogo } : {}),
          popularActions: curated ? [...curated.popularActions] : [],
          status: "disconnected",
          accountLabel: null,
          composioAccountId: null,
          permissionMode: "ask_write",
          lastError: null,
        };
      }),
    };
  });

  const connect: ConnectorServiceShape["connect"] = Effect.fn("ConnectorService.connect")(
    function* (input) {
      const { auth, userId } = yield* requireComposioAuth;
      const curated = findCuratedConnector(input.connectorId);
      const resolvedId = curated?.id ?? input.connectorId.trim().toLowerCase();
      const existing = (yield* readRow(input.connectorId)) ?? (yield* readRow(resolvedId));
      const toolkitSlug =
        input.composioToolkitSlug ??
        curated?.composioToolkitSlug ??
        existing?.composio_toolkit_slug ??
        resolvedId;
      const name = input.name ?? curated?.name ?? existing?.name ?? toolkitSlug;
      const description = input.description ?? curated?.description ?? existing?.description ?? "";
      const category = curated?.category ?? existing?.category ?? "other";
      const logoUrl =
        input.logoUrl ??
        curated?.logoUrl ??
        existing?.logo_url ??
        `https://logos.composio.dev/api/${toolkitSlug}`;

      const authCacheKey = `${typeof auth === "string" ? "key" : "proxy"}:${toolkitSlug.toLowerCase()}`;
      let authConfigId = authConfigCache.get(authCacheKey);
      if (!authConfigId) {
        authConfigId = yield* ComposioClient.ensureManagedAuthConfig(auth, toolkitSlug).pipe(
          Effect.mapError(toRpcError),
        );
        authConfigCache.set(authCacheKey, authConfigId);
      }
      const linked = yield* ComposioClient.initiateConnectedAccountLink(auth, {
        authConfigId,
        userId,
      }).pipe(
        Effect.tapError(() =>
          Effect.sync(() => {
            authConfigCache.delete(authCacheKey);
          }),
        ),
        Effect.mapError(toRpcError),
      );

      const accountId = linked.connected_account_id ?? linked.id;
      if (!accountId) {
        return yield* new CustomizeRpcError({
          message: `Could not start sign-in for ${name}.`,
        });
      }
      const redirectUrl = linked.redirect_url ?? linked.redirectUrl ?? null;
      const status = redirectUrl ? "pending" : normalizeStatus(linked.status ?? "ACTIVE");
      const targetConnectorId = existing?.connector_id ?? resolvedId;

      if (redirectUrl) {
        const nowMs = yield* Clock.currentTimeMillis;
        pendingAccounts.set(targetConnectorId, { accountId, atMs: nowMs });
      } else {
        pendingAccounts.delete(targetConnectorId);
      }
      invalidateSyncCache();

      yield* upsertRow({
        connectorId: targetConnectorId,
        composioToolkitSlug: toolkitSlug,
        name,
        description,
        category,
        logoUrl,
        composioAccountId: accountId,
        status,
        accountLabel: existing?.account_label ?? null,
        permissionMode: normalizePermission(existing?.permission_mode),
        lastError: null,
      });

      return {
        connectorId: targetConnectorId,
        composioAccountId: accountId,
        redirectUrl,
        status,
      };
    },
  );

  const poll: ConnectorServiceShape["poll"] = Effect.fn("ConnectorService.poll")(function* (input) {
    const { auth } = yield* requireComposioAuth;
    const nowMs = yield* Clock.currentTimeMillis;
    const curatedFallback = findCuratedConnector(input.connectorId);
    const row =
      (yield* readRow(input.connectorId)) ??
      (curatedFallback ? yield* readRow(curatedFallback.id) : null);
    const pendingId =
      getActivePendingAccount(input.connectorId, nowMs) ??
      (row ? getActivePendingAccount(row.connector_id, nowMs) : null);
    const pollAccountId = pendingId ?? row?.composio_account_id ?? null;
    if (!row || !pollAccountId) {
      const resolvedLogo = curatedFallback?.logoUrl;
      return {
        id: curatedFallback?.id ?? input.connectorId,
        composioToolkitSlug: curatedFallback?.composioToolkitSlug ?? input.connectorId,
        name: curatedFallback?.name ?? input.connectorId,
        description: curatedFallback?.description ?? "",
        category: curatedFallback?.category ?? "other",
        ...(resolvedLogo ? { logoUrl: resolvedLogo } : {}),
        popularActions: curatedFallback ? [...curatedFallback.popularActions] : [],
        status: "disconnected",
        accountLabel: null,
        composioAccountId: null,
        permissionMode: "ask_write",
        lastError: null,
      };
    }

    const remote = yield* ComposioClient.getConnectedAccount(auth, pollAccountId).pipe(
      Effect.mapError(toRpcError),
    );
    const nextStatus = normalizeStatus(remote.status);
    const nextLabel = remote.alias ?? remote.word_id ?? row.account_label;

    if (nextStatus === "connected" || nextStatus === "error" || nextStatus === "disconnected") {
      pendingAccounts.delete(row.connector_id);
      pendingAccounts.delete(input.connectorId);
      invalidateSyncCache();
    }

    yield* upsertRow({
      connectorId: row.connector_id,
      composioToolkitSlug: row.composio_toolkit_slug,
      name: row.name,
      description: row.description,
      category: row.category,
      logoUrl: row.logo_url,
      composioAccountId: nextStatus === "disconnected" ? null : pollAccountId,
      status: nextStatus,
      accountLabel: nextStatus === "disconnected" ? null : nextLabel,
      permissionMode: normalizePermission(row.permission_mode),
      lastError: nextStatus === "error" ? `Account status: ${remote.status}` : null,
    });

    const updated = yield* readRow(row.connector_id);
    return updated ? buildItemFromRow(updated) : buildItemFromRow(row);
  });

  const setPermission: ConnectorServiceShape["setPermission"] = Effect.fn(
    "ConnectorService.setPermission",
  )(function* (input) {
    const existing = yield* readRow(input.connectorId);
    const curated = CURATED_CONNECTORS_BY_ID.get(input.connectorId);
    if (!existing && !curated) {
      return yield* new CustomizeRpcError({
        message: `Unknown connector: ${input.connectorId}`,
      });
    }
    yield* upsertRow({
      connectorId: input.connectorId,
      composioToolkitSlug:
        existing?.composio_toolkit_slug ?? curated?.composioToolkitSlug ?? input.connectorId,
      name: existing?.name ?? curated?.name ?? input.connectorId,
      description: existing?.description ?? curated?.description ?? "",
      category: existing?.category ?? curated?.category ?? "other",
      logoUrl: existing?.logo_url ?? curated?.logoUrl ?? null,
      composioAccountId: existing?.composio_account_id ?? null,
      status: normalizeStatus(existing?.status),
      accountLabel: existing?.account_label ?? null,
      permissionMode: input.permissionMode,
      lastError: existing?.last_error ?? null,
    });
    const updated = yield* readRow(input.connectorId);
    if (!updated) {
      return yield* new CustomizeRpcError({ message: "Failed to update permission mode." });
    }
    return buildItemFromRow(updated);
  });

  const disconnect: ConnectorServiceShape["disconnect"] = Effect.fn("ConnectorService.disconnect")(
    function* (input) {
      const curated = findCuratedConnector(input.connectorId);
      const row =
        (yield* readRow(input.connectorId)) ?? (curated ? yield* readRow(curated.id) : null);
      const targetSlug = (
        row?.composio_toolkit_slug ??
        curated?.composioToolkitSlug ??
        input.connectorId
      ).toLowerCase();
      const { auth, userId } = yield* resolveComposioAuth;
      if (auth) {
        const accountIdsToDelete = new Set<string>();
        if (row?.composio_account_id) accountIdsToDelete.add(row.composio_account_id);
        const remoteAccounts = yield* ComposioClient.listConnectedAccounts(auth, userId).pipe(
          Effect.orElseSucceed(
            () => [] as ReadonlyArray<ComposioClient.ComposioConnectedAccountItem>,
          ),
        );
        for (const account of remoteAccounts) {
          if (account.toolkit?.slug?.toLowerCase() === targetSlug) {
            accountIdsToDelete.add(account.id);
          }
        }
        for (const accountId of accountIdsToDelete) {
          yield* ComposioClient.deleteConnectedAccount(auth, accountId).pipe(Effect.ignore);
        }
      }
      pendingAccounts.delete(row?.connector_id ?? input.connectorId);
      invalidateSyncCache();
      yield* sql`
        DELETE FROM connector_connections
        WHERE connector_id = ${row?.connector_id ?? input.connectorId}
      `.pipe(Effect.asVoid, Effect.mapError(toRpcError));
    },
  );

  const capabilities: ConnectorServiceShape["capabilities"] = Effect.fn(
    "ConnectorService.capabilities",
  )(function* (input) {
    const { auth } = yield* requireComposioAuth;
    const curated = CURATED_CONNECTORS_BY_ID.get(input.connectorId);
    const row = yield* readRow(input.connectorId);
    const slug = curated?.composioToolkitSlug ?? row?.composio_toolkit_slug ?? input.connectorId;
    const tools = yield* ComposioClient.listTools(auth, { toolkitSlug: slug, limit: 30 }).pipe(
      Effect.mapError(toRpcError),
    );
    return {
      connectorId: input.connectorId,
      capabilities: tools.map((tool) => ({
        slug: tool.slug,
        name: tool.name?.trim() || tool.slug,
        description: tool.description ?? "",
        isWrite: isWriteActionSlug(tool.slug),
      })),
    };
  });

  const searchActions: ConnectorServiceShape["searchActions"] = Effect.fn(
    "ConnectorService.searchActions",
  )(function* (input) {
    const limit = input.limit ?? 10;
    const cacheKey = `${input.toolkitSlug.toLowerCase()}::${input.query.trim().toLowerCase()}::${limit}`;
    const nowMs = yield* Clock.currentTimeMillis;
    const cached = searchActionsCache.get(cacheKey);
    if (cached && nowMs - cached.atMs < SEARCH_ACTIONS_CACHE_TTL_MS) {
      return cached.items;
    }
    const { auth } = yield* requireComposioAuth;
    const items = yield* ComposioClient.listTools(auth, {
      toolkitSlug: input.toolkitSlug,
      search: input.query,
      limit,
    }).pipe(Effect.mapError(toRpcError));
    if (searchActionsCache.size >= 200) searchActionsCache.clear();
    searchActionsCache.set(cacheKey, { atMs: nowMs, items });
    return items;
  });

  const executeAction: ConnectorServiceShape["executeAction"] = Effect.fn(
    "ConnectorService.executeAction",
  )(function* (input) {
    const { auth, userId } = yield* requireComposioAuth;
    const curated = findCuratedConnector(input.connectorId);
    const resolvedId = curated?.id ?? input.connectorId.trim().toLowerCase();
    const resolveRow = Effect.gen(function* () {
      const direct = (yield* readRow(input.connectorId)) ?? (yield* readRow(resolvedId));
      if (direct) return direct;
      const all = yield* readAllRows();
      const target = resolvedId;
      return all.find((r) => r.composio_toolkit_slug.toLowerCase() === target) ?? null;
    });

    let row = yield* resolveRow;
    if (!row || normalizeStatus(row.status) !== "connected" || !row.composio_account_id) {
      yield* syncWithComposio(auth, userId, true);
      row = yield* resolveRow;
    }

    if (!row || normalizeStatus(row.status) !== "connected" || !row.composio_account_id) {
      const initiated = yield* connect({ connectorId: resolvedId }).pipe(
        Effect.orElseSucceed(() => null),
      );
      return {
        kind: "needs_auth" as const,
        connectorId: row?.connector_id ?? resolvedId,
        name: row?.name ?? curated?.name ?? resolvedId,
        redirectUrl: initiated?.redirectUrl ?? null,
      };
    }

    const mode = normalizePermission(row.permission_mode);
    const isWrite = isWriteActionSlug(input.actionSlug);
    if (isWrite && mode === "read_only") {
      return {
        kind: "blocked_read_only" as const,
        message: `${row.name} is set to Read-only. Change its permission in Plugins to run ${input.actionSlug}.`,
      };
    }
    if (isWrite && mode === "ask_write" && !input.bypassAskWrite) {
      return {
        kind: "needs_confirmation" as const,
        message: `Action ${input.actionSlug} on ${row.name} modifies external data. Ask the user for confirmation, then retry with confirmed: true.`,
      };
    }

    const result = yield* ComposioClient.executeTool(auth, {
      toolSlug: input.actionSlug,
      userId,
      connectedAccountId: row.composio_account_id,
      arguments: input.arguments,
    }).pipe(Effect.mapError(toRpcError));

    if (result.error) {
      return yield* new CustomizeRpcError({ message: result.error });
    }
    return { kind: "executed" as const, data: result.data ?? result };
  });

  return ConnectorService.of({
    list,
    setApiKey,
    searchCatalog,
    connect,
    poll,
    setPermission,
    disconnect,
    capabilities,
    searchActions,
    executeAction,
  });
});

export const layer = Layer.effect(ConnectorService, make);

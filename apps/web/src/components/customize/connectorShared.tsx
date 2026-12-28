import type {
  ConnectorCatalogItem,
  ConnectorCategory,
  ConnectorPermissionMode,
  EnvironmentId,
} from "@von/contracts";
import { useGT } from "gt-react";
import { PlugIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ensureLocalApi } from "../../localApi";
import { customizeAtoms, unwrapCommandResult } from "../../state/customize";
import { useAtomCommand } from "../../state/use-atom-command";

const GENERATED_WORD_ID_RE = /_[a-z]+-[a-z]+$/i;

const DARK_MONOCHROME_SLUGS = new Set([
  "tavily",
  "attio",
  "zendesk",
  "github",
  "vercel",
  "twitter",
  "x",
  "notion",
  "openai",
  "anthropic",
  "resend",
  "cal",
  "clerk",
  "cursor",
  "apple",
  "nextjs",
  "prisma",
  "render",
  "deno",
  "bun",
  "upstash",
  "planetscale",
  "framer",
]);

export function ConnectorLogo({
  connector,
  sizeClass = "size-7",
  fallbackIconClass = "size-3.5",
}: {
  readonly connector: Pick<ConnectorCatalogItem, "name" | "logoUrl" | "composioToolkitSlug">;
  readonly sizeClass?: string;
  readonly fallbackIconClass?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!connector.logoUrl || failed) {
    return (
      <div
        className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-md bg-muted/60`}
      >
        <PlugIcon className={`${fallbackIconClass} text-muted-foreground`} />
      </div>
    );
  }

  const isMonochromeDark = DARK_MONOCHROME_SLUGS.has(connector.composioToolkitSlug.toLowerCase());

  return (
    <img
      alt={connector.name}
      className={`${sizeClass} shrink-0 object-contain${isMonochromeDark ? " dark:invert" : ""}`}
      loading="lazy"
      src={connector.logoUrl}
      onError={() => setFailed(true)}
    />
  );
}

export const CATEGORY_ORDER: ReadonlyArray<ConnectorCategory> = [
  "email_meetings",
  "chat",
  "dev_infra",
  "docs_pm",
  "design_media",
  "crm_marketing",
  "support",
  "finance_legal",
  "hr_recruiting",
  "research_web",
  "other",
];

export type PluginTypeFilter = "all" | "apps" | "skills";
export type PluginStatusFilter = "all" | "connected" | "not_connected";
export type PluginCategoryFilter = "all" | ConnectorCategory;

export function getCategoryLabel(
  gt: ReturnType<typeof useGT>,
  category: ConnectorCategory,
): string {
  switch (category) {
    case "email_meetings":
      return gt("Email & Calendar");
    case "chat":
      return gt("Messaging");
    case "dev_infra":
      return gt("Development");
    case "docs_pm":
      return gt("Docs & Tasks");
    case "design_media":
      return gt("Design & Analytics");
    case "crm_marketing":
      return gt("Sales & Marketing");
    case "support":
      return gt("Support");
    case "finance_legal":
      return gt("Finance & Legal");
    case "hr_recruiting":
      return gt("HR & Recruiting");
    case "research_web":
      return gt("Search & Web");
    case "other":
      return gt("More");
  }
}

export function getPermissionLabel(
  gt: ReturnType<typeof useGT>,
  mode: ConnectorPermissionMode,
): string {
  switch (mode) {
    case "read_only":
      return gt("Read-only");
    case "ask_write":
      return gt("Ask before writing");
    case "full_auto":
      return gt("Full auto");
  }
}

export function readableAccountLabel(label: string | null): string | null {
  if (!label) return null;
  const trimmed = label.trim();
  if (!trimmed || GENERATED_WORD_ID_RE.test(trimmed)) return null;
  return trimmed;
}

export function useConnectorActions(environmentId: EnvironmentId) {
  const gt = useGT();
  const connectCmd = useAtomCommand(customizeAtoms.connectConnector, { label: "connect app" });
  const pollCmd = useAtomCommand(customizeAtoms.pollConnector, { label: "poll connector" });
  const setPermissionCmd = useAtomCommand(customizeAtoms.setPermission, {
    label: "set connector permission",
  });
  const disconnectCmd = useAtomCommand(customizeAtoms.disconnectConnector, {
    label: "disconnect connector",
  });

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [startingIds, setStartingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [waitingConnectors, setWaitingConnectors] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const pollAttemptsRef = useRef<Map<string, number>>(new Map());

  const stopWaiting = (connectorId: string) => {
    pollAttemptsRef.current.delete(connectorId);
    setWaitingConnectors((prev) => {
      if (!prev.has(connectorId)) return prev;
      const next = new Map(prev);
      next.delete(connectorId);
      return next;
    });
  };

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- Polls active OAuth logins and immediately re-checks on window focus.
  useEffect(() => {
    if (waitingConnectors.size === 0) return;
    let cancelled = false;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const inFlight = new Set<string>();

    const clearConnector = (connectorId: string) => {
      pollAttemptsRef.current.delete(connectorId);
      setWaitingConnectors((prev) => {
        if (!prev.has(connectorId)) return prev;
        const next = new Map(prev);
        next.delete(connectorId);
        return next;
      });
    };

    const runPoll = async (connectorId: string, displayName: string) => {
      if (cancelled || inFlight.has(connectorId)) return false;
      inFlight.add(connectorId);
      const raw = await pollCmd({ environmentId, input: { connectorId } });
      inFlight.delete(connectorId);
      if (cancelled) return true;
      const res = unwrapCommandResult(raw);
      if (!res.ok) return false;
      if (res.value.status === "connected") {
        clearConnector(connectorId);
        return true;
      }
      if (res.value.status === "error") {
        clearConnector(connectorId);
        setErrorMessage(
          res.value.lastError ?? gt("Could not finish connecting {name}.", { name: displayName }),
        );
        return true;
      }
      return false;
    };

    const schedule = (connectorId: string, displayName: string) => {
      if (cancelled) return;
      const attempt = pollAttemptsRef.current.get(connectorId) ?? 0;
      if (attempt >= 90) {
        clearConnector(connectorId);
        setErrorMessage(
          gt("Sign-in timed out for {name}. Click Connect to try again.", { name: displayName }),
        );
        return;
      }
      const delayMs = attempt < 15 ? 2000 : 4000;
      timers.set(
        connectorId,
        setTimeout(() => {
          pollAttemptsRef.current.set(connectorId, attempt + 1);
          void runPoll(connectorId, displayName).then((done) => {
            if (!done && !cancelled) schedule(connectorId, displayName);
          });
        }, delayMs),
      );
    };

    for (const [connectorId, displayName] of waitingConnectors) {
      schedule(connectorId, displayName);
    }

    const handleReturn = () => {
      if (document.visibilityState !== "visible") return;
      for (const [connectorId, displayName] of waitingConnectors) {
        void runPoll(connectorId, displayName);
      }
    };

    window.addEventListener("focus", handleReturn);
    document.addEventListener("visibilitychange", handleReturn);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", handleReturn);
      document.removeEventListener("visibilitychange", handleReturn);
      for (const timer of timers.values()) clearTimeout(timer);
    };
  }, [environmentId, gt, pollCmd, waitingConnectors]);

  const handleConnect = async (connector: ConnectorCatalogItem) => {
    setErrorMessage(null);
    setStartingIds((prev) => new Set(prev).add(connector.id));
    const res = unwrapCommandResult(
      await connectCmd({
        environmentId,
        input: {
          connectorId: connector.id,
          composioToolkitSlug: connector.composioToolkitSlug,
          name: connector.name,
          description: connector.description,
          ...(connector.logoUrl ? { logoUrl: connector.logoUrl } : {}),
        },
      }),
    );
    setStartingIds((prev) => {
      const next = new Set(prev);
      next.delete(connector.id);
      return next;
    });
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }
    if (!res.value.redirectUrl) {
      if (res.value.status === "connected") {
        stopWaiting(connector.id);
      } else {
        setErrorMessage(gt("Could not start sign-in for {name}.", { name: connector.name }));
      }
      return;
    }
    try {
      await ensureLocalApi().shell.openExternal(res.value.redirectUrl);
      pollAttemptsRef.current.set(connector.id, 0);
      setWaitingConnectors((prev) => {
        const next = new Map(prev);
        next.set(connector.id, connector.name);
        return next;
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleSetPermission = async (
    connectorId: string,
    permissionMode: ConnectorPermissionMode,
  ) => {
    setErrorMessage(null);
    const res = unwrapCommandResult(
      await setPermissionCmd({ environmentId, input: { connectorId, permissionMode } }),
    );
    if (!res.ok) setErrorMessage(res.message);
  };

  const handleDisconnect = async (connectorId: string) => {
    setErrorMessage(null);
    stopWaiting(connectorId);
    const res = unwrapCommandResult(await disconnectCmd({ environmentId, input: { connectorId } }));
    if (!res.ok) setErrorMessage(res.message);
  };

  return {
    errorMessage,
    clearError: () => setErrorMessage(null),
    startingIds,
    waitingIds: waitingConnectors,
    stopWaiting,
    handleConnect,
    handleSetPermission,
    handleDisconnect,
  };
}

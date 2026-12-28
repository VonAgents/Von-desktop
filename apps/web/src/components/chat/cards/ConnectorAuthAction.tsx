import type { EnvironmentId } from "@von/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, ExternalLinkIcon, PlugIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { ensureLocalApi } from "../../../localApi";
import { customizeAtoms, unwrapCommandResult } from "../../../state/customize";
import { useAtomCommand } from "../../../state/use-atom-command";
import { Button } from "../../ui/button";
import { Spinner } from "../../ui/spinner";

export interface ConnectorAuthPayload {
  readonly connectorId: string;
  readonly name: string | null;
  readonly redirectUrl: string | null;
}

function unwrapAuthRecord(rawOutput: unknown): Record<string, unknown> | null {
  let parsed: unknown = rawOutput;
  if (typeof rawOutput === "string") {
    try {
      parsed = JSON.parse(rawOutput);
    } catch {
      return null;
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record.kind === "needs_auth" && typeof record.connectorId === "string") {
    return record;
  }
  if (Array.isArray(record.content)) {
    for (const block of record.content) {
      if (typeof block === "object" && block !== null && "text" in block) {
        const inner = unwrapAuthRecord((block as { text?: unknown }).text);
        if (inner) return inner;
      }
    }
  }
  return null;
}

function formatConnectorLabel(payload: ConnectorAuthPayload): string {
  if (payload.name?.trim()) return payload.name.trim();
  const id = payload.connectorId.replace(/[_-]+/g, " ").trim();
  return id ? `${id.charAt(0).toUpperCase()}${id.slice(1)}` : payload.connectorId;
}

export function parseConnectorAuthPayload(rawOutput: unknown): ConnectorAuthPayload | null {
  const record = unwrapAuthRecord(rawOutput);
  if (!record || typeof record.connectorId !== "string") return null;
  return {
    connectorId: record.connectorId,
    name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : null,
    redirectUrl: typeof record.redirectUrl === "string" ? record.redirectUrl : null,
  };
}

export function ConnectorAuthAction({
  environmentId,
  payload,
}: {
  readonly environmentId: EnvironmentId;
  readonly payload: ConnectorAuthPayload;
}) {
  const gt = useGT();
  const displayName = formatConnectorLabel(payload);
  const connectCmd = useAtomCommand(customizeAtoms.connectConnector, {
    label: "connect plugin from chat",
  });
  const pollCmd = useAtomCommand(customizeAtoms.pollConnector, {
    label: "poll plugin from chat",
  });

  const [state, setState] = useState<"idle" | "connecting" | "connected" | "error">("idle");
  const [connectAttempt, setConnectAttempt] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [usedInitialLink, setUsedInitialLink] = useState(false);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- Polls OAuth completion and re-checks on tab focus while waiting for sign-in.
  useEffect(() => {
    if (state !== "connecting" || connectAttempt === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;

    const runPoll = async () => {
      if (cancelled || inFlight) return false;
      inFlight = true;
      const raw = await pollCmd({ environmentId, input: { connectorId: payload.connectorId } });
      inFlight = false;
      if (cancelled) return true;
      const res = unwrapCommandResult(raw);
      if (res.ok && res.value.status === "connected") {
        setState("connected");
        return true;
      }
      if (res.ok && res.value.status === "error") {
        setState("error");
        setErrorMessage(
          res.value.lastError ?? gt("Could not connect {name}.", { name: displayName }),
        );
        return true;
      }
      return false;
    };

    const schedule = (attempt: number) => {
      if (cancelled) return;
      if (attempt >= 90) {
        setState("idle");
        setErrorMessage(
          gt("Sign-in timed out for {name}. Click Retry to try again.", { name: displayName }),
        );
        return;
      }
      const delayMs = attempt < 15 ? 2000 : 4000;
      timer = setTimeout(() => {
        void runPoll().then((done) => {
          if (!done && !cancelled) schedule(attempt + 1);
        });
      }, delayMs);
    };

    const handleReturn = () => {
      if (document.visibilityState === "visible") {
        void runPoll();
      }
    };

    window.addEventListener("focus", handleReturn);
    document.addEventListener("visibilitychange", handleReturn);
    schedule(0);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", handleReturn);
      document.removeEventListener("visibilitychange", handleReturn);
    };
  }, [connectAttempt, displayName, environmentId, gt, payload.connectorId, pollCmd, state]);

  const handleConnect = async () => {
    setErrorMessage(null);
    setState("connecting");
    let url = !usedInitialLink ? payload.redirectUrl : null;
    if (!url) {
      const res = unwrapCommandResult(
        await connectCmd({ environmentId, input: { connectorId: payload.connectorId } }),
      );
      if (!res.ok) {
        setState("error");
        setErrorMessage(res.message);
        return;
      }
      if (res.value.status === "connected" && !res.value.redirectUrl) {
        setState("connected");
        return;
      }
      url = res.value.redirectUrl;
    } else {
      setUsedInitialLink(true);
    }
    if (!url) {
      setState("error");
      setErrorMessage(gt("Could not open sign-in for {name}.", { name: displayName }));
      return;
    }
    try {
      await ensureLocalApi().shell.openExternal(url);
      setConnectAttempt((prev) => prev + 1);
    } catch (error) {
      setState("error");
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
      <div className="flex items-center gap-2 text-xs text-foreground">
        <PlugIcon className="size-3.5 text-muted-foreground" />
        <span>
          {state === "connected" ? (
            <T>Connected {displayName}. Ask me to continue.</T>
          ) : (
            <T>Connect {displayName} to continue</T>
          )}
        </span>
      </div>
      {state === "connected" ? (
        <Button disabled size="xs" variant="secondary">
          <CheckIcon className="size-3" />
          <span>
            <T>Connected</T>
          </span>
        </Button>
      ) : state === "connecting" ? (
        <Button
          aria-label={gt("Retry connecting {name}", { name: displayName })}
          size="xs"
          variant="outline"
          onClick={() => void handleConnect()}
        >
          <Spinner className="size-3" />
          <span>
            <T>Waiting</T>
          </span>
        </Button>
      ) : (
        <Button
          aria-label={gt("Connect {name}", { name: displayName })}
          size="xs"
          onClick={() => void handleConnect()}
        >
          {state === "error" ? (
            <>
              <RefreshCwIcon className="size-3" />
              <span>
                <T>Retry</T>
              </span>
            </>
          ) : (
            <>
              <ExternalLinkIcon className="size-3" />
              <span>
                <T>Connect {displayName}</T>
              </span>
            </>
          )}
        </Button>
      )}
      {errorMessage ? <div className="w-full text-2xs text-destructive">{errorMessage}</div> : null}
    </div>
  );
}

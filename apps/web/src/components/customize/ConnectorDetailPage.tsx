import type { ConnectorCatalogItem, ConnectorPermissionMode, EnvironmentId } from "@von/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronRightIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { ensureLocalApi } from "../../localApi";
import { customizeAtoms, unwrapCommandResult } from "../../state/customize";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { registerCommands } from "../../shortcuts/dispatcher";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../../theme/workspaceTitlebar";
import { Button } from "../ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { getCuratedSkillsForConnector } from "./builtinSkills";
import {
  ConnectorLogo,
  getCategoryLabel,
  getPermissionLabel,
  readableAccountLabel,
  useConnectorActions,
} from "./connectorShared";
import { getConnectorShowcase } from "./connectorShowcase";

const PERMISSION_MODES: ReadonlyArray<ConnectorPermissionMode> = [
  "read_only",
  "ask_write",
  "full_auto",
];

function getCapabilitiesLabel(gt: ReturnType<typeof useGT>, mode: ConnectorPermissionMode): string {
  return mode === "read_only" ? gt("Interactive, Read-only") : gt("Interactive, Write");
}

const OPEN_OVERLAY_SELECTOR = [
  "dialog-popup",
  "alert-dialog-popup",
  "command-dialog-popup",
  "sheet-popup",
  "menu-popup",
  "select-popup",
  "popover-popup",
  "combobox-popup",
  "autocomplete-popup",
]
  .map((slot) => `[data-slot="${slot}"]:is([data-open],[data-ending-style])`)
  .join(",");

function InfoRow({
  label,
  children,
}: {
  readonly label: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-center gap-4 border-t border-border py-3 text-sm sm:grid-cols-[11rem_1fr]">
      <div className="text-muted-foreground">{label}</div>
      <div className="min-w-0 text-foreground">{children}</div>
    </div>
  );
}

export function ConnectorDetailPage({
  environmentId,
  connectorId,
  seedConnector,
  onBack,
  onOpenSkill,
}: {
  readonly environmentId: EnvironmentId;
  readonly connectorId: string;
  readonly seedConnector?: ConnectorCatalogItem | null;
  readonly onBack: () => void;
  readonly onOpenSkill?: ((skillId: string) => void) | undefined;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const query = useEnvironmentQuery(customizeAtoms.connectorsList({ environmentId, input: {} }));
  const searchCatalogCmd = useAtomCommand(customizeAtoms.searchCatalog, {
    label: "lookup connector",
  });
  const {
    errorMessage,
    clearError,
    startingIds,
    waitingIds,
    stopWaiting,
    handleConnect,
    handleSetPermission,
    handleDisconnect,
  } = useConnectorActions(environmentId);

  const [menuOpen, setMenuOpen] = useState(false);
  const [lookedUp, setLookedUp] = useState<{
    readonly targetId: string;
    readonly item: ConnectorCatalogItem | null;
    readonly done: boolean;
  }>({ targetId: "", item: null, done: false });

  const connectors = query.data?.connectors ?? [];
  const authAvailable = query.data?.hasApiKey ?? true;
  const targetLower = connectorId.trim().toLowerCase();

  const matchedFromList =
    connectors.find(
      (item) =>
        item.id.toLowerCase() === targetLower ||
        item.composioToolkitSlug.toLowerCase() === targetLower,
    ) ?? null;

  const seedMatch =
    seedConnector &&
    (seedConnector.id.toLowerCase() === targetLower ||
      seedConnector.composioToolkitSlug.toLowerCase() === targetLower)
      ? seedConnector
      : null;

  const lookupMatch = lookedUp.targetId === targetLower ? lookedUp.item : null;
  const connector = matchedFromList ?? seedMatch ?? lookupMatch;

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- Looks up non-curated apps when opened directly by URL.
  useEffect(() => {
    if (query.isPending || matchedFromList || seedMatch || !authAvailable) return;
    let cancelled = false;
    void searchCatalogCmd({ environmentId, input: { query: targetLower, limit: 8 } }).then(
      (raw) => {
        if (cancelled) return;
        const res = unwrapCommandResult(raw);
        const found = res.ok
          ? (res.value.items.find(
              (item) =>
                item.id.toLowerCase() === targetLower ||
                item.composioToolkitSlug.toLowerCase() === targetLower,
            ) ?? null)
          : null;
        setLookedUp({ targetId: targetLower, item: found, done: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [
    authAvailable,
    environmentId,
    matchedFromList,
    query.isPending,
    searchCatalogCmd,
    seedMatch,
    targetLower,
  ]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- Registers Escape-to-back shortcut while the detail view is mounted.
  useEffect(() => {
    return registerCommands(
      {},
      {
        observe: (event, consumed) => {
          if (consumed || event.repeat || event.isComposing || event.key !== "Escape") return;
          if (menuOpen) return;
          if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
          const target = event.target;
          if (
            target instanceof HTMLElement &&
            (target.tagName === "INPUT" ||
              target.tagName === "TEXTAREA" ||
              target.tagName === "SELECT" ||
              target.isContentEditable)
          ) {
            return;
          }
          if (document.querySelector(OPEN_OVERLAY_SELECTOR)) return;
          event.preventDefault();
          onBack();
        },
      },
    );
  }, [menuOpen, onBack]);

  const handleUsePrompt = (prompt: string) => {
    if (!connector) return;
    const text = `Use ${connector.name}: ${prompt}`;
    void navigate({
      href: `/new?prompt=${encodeURIComponent(text)}`,
    });
  };

  const isLoadingMissing =
    !connector &&
    (query.isPending || (authAvailable && (lookedUp.targetId !== targetLower || !lookedUp.done)));

  return (
    <SidebarInset className="flex h-full min-h-0 flex-col overflow-hidden">
      <div
        className={`flex h-[var(--workspace-topbar-height)] shrink-0 items-center px-6 ${COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS}`}
      >
        <div className="mx-auto flex w-full max-w-[680px] items-center">
          <nav aria-label={gt("Breadcrumb")} className="flex min-w-0 items-center gap-1.5 text-sm">
            <button
              aria-keyshortcuts="Escape"
              className="plugin-control -ml-1.5 shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border focus-visible:ring-inset"
              type="button"
              onClick={onBack}
            >
              <T>Connectors</T>
            </button>
            {connector ? (
              <>
                <ChevronRightIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground/60"
                />
                <span aria-current="page" className="truncate font-medium text-foreground">
                  {connector.name}
                </span>
              </>
            ) : null}
          </nav>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
        <div className="px-6 pt-2 pb-10 sm:pt-3 sm:pb-14">
          <div className="plugin-view-in mx-auto flex w-full max-w-[680px] flex-col">
            {isLoadingMissing ? (
              <div className="flex items-center justify-center py-24 text-muted-foreground text-sm">
                <Spinner className="mr-2 size-4" />
                <span>
                  <T>Loading app...</T>
                </span>
              </div>
            ) : !connector ? (
              <div className="flex flex-col items-start gap-4 py-16">
                <h1 className="font-semibold text-foreground text-xl tracking-tight">
                  <T>App not found</T>
                </h1>
                <p className="text-muted-foreground text-sm">
                  <T>We could not find this app in your Plugins list.</T>
                </p>
                <Button size="sm" variant="outline" onClick={onBack}>
                  <T>Back to Plugins</T>
                </Button>
              </div>
            ) : (
              <ConnectorDetailBody
                authAvailable={authAvailable}
                clearError={clearError}
                connector={connector}
                errorMessage={errorMessage}
                gt={gt}
                handleConnect={handleConnect}
                handleDisconnect={handleDisconnect}
                handleSetPermission={handleSetPermission}
                handleUsePrompt={handleUsePrompt}
                menuOpen={menuOpen}
                onOpenSkill={onOpenSkill}
                setMenuOpen={setMenuOpen}
                starting={startingIds.has(connector.id)}
                stopWaiting={stopWaiting}
                waiting={waitingIds.has(connector.id)}
              />
            )}
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}

function ConnectorDetailBody({
  connector,
  authAvailable,
  starting,
  waiting,
  errorMessage,
  clearError,
  menuOpen,
  setMenuOpen,
  handleConnect,
  handleSetPermission,
  handleDisconnect,
  stopWaiting,
  handleUsePrompt,
  onOpenSkill,
  gt,
}: {
  readonly connector: ConnectorCatalogItem;
  readonly authAvailable: boolean;
  readonly starting: boolean;
  readonly waiting: boolean;
  readonly errorMessage: string | null;
  readonly clearError: () => void;
  readonly menuOpen: boolean;
  readonly setMenuOpen: (open: boolean) => void;
  readonly handleConnect: (connector: ConnectorCatalogItem) => Promise<void>;
  readonly handleSetPermission: (
    connectorId: string,
    mode: ConnectorPermissionMode,
  ) => Promise<void>;
  readonly handleDisconnect: (connectorId: string) => Promise<void>;
  readonly stopWaiting: (connectorId: string) => void;
  readonly handleUsePrompt: (prompt: string) => void;
  readonly onOpenSkill?: ((skillId: string) => void) | undefined;
  readonly gt: ReturnType<typeof useGT>;
}) {
  const showcase = getConnectorShowcase(connector);
  const relatedSkills = getCuratedSkillsForConnector(connector.id);
  const isConnected = connector.status === "connected";
  const isError = connector.status === "error";
  const accountLabel = isConnected ? readableAccountLabel(connector.accountLabel) : null;

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <ConnectorLogo connector={connector} sizeClass="size-9" fallbackIconClass="size-6" />
          <h1 className="truncate font-semibold text-2xl leading-tight text-foreground tracking-tight">
            {connector.name}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {waiting ? (
            <>
              <Button
                aria-label={gt("Reopen sign-in for {name}", { name: connector.name })}
                size="sm-pill"
                variant="outline"
                onClick={() => void handleConnect(connector)}
              >
                <Spinner className="size-3.5" />
                <span>
                  <T>Waiting</T>
                </span>
              </Button>
              <Button
                aria-label={gt("Cancel waiting for {name}", { name: connector.name })}
                size="icon-sm-pill"
                variant="ghost"
                onClick={() => stopWaiting(connector.id)}
              >
                <XIcon className="size-4" />
              </Button>
            </>
          ) : isConnected ? (
            <Menu open={menuOpen} onOpenChange={setMenuOpen}>
              <MenuTrigger
                render={
                  <button
                    aria-label={gt("Manage {name}", { name: connector.name })}
                    className="plugin-control inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground data-popup-open:bg-accent data-popup-open:text-foreground focus-visible:outline-none focus-visible:bg-accent focus-visible:ring-1 focus-visible:ring-border focus-visible:ring-inset sm:size-7"
                    type="button"
                  />
                }
              >
                <EllipsisIcon className="size-4" />
              </MenuTrigger>
              <MenuPopup align="end">
                <div className="px-2 py-1 font-medium text-2xs text-muted-foreground">
                  <T>Permissions</T>
                </div>
                <MenuRadioGroup
                  value={connector.permissionMode}
                  onValueChange={(value) => {
                    if (value === "read_only" || value === "ask_write" || value === "full_auto") {
                      setMenuOpen(false);
                      void handleSetPermission(connector.id, value);
                    }
                  }}
                >
                  {PERMISSION_MODES.map((mode) => (
                    <MenuRadioItem key={mode} value={mode}>
                      <span className="flex items-center justify-between gap-3">
                        <span>{getPermissionLabel(gt, mode)}</span>
                        {connector.permissionMode === mode ? (
                          <CheckIcon className="size-3.5" />
                        ) : null}
                      </span>
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
                <MenuSeparator />
                <MenuItem
                  onClick={() => {
                    setMenuOpen(false);
                    void handleConnect(connector);
                  }}
                >
                  <RefreshCwIcon className="size-3.5" />
                  <span>
                    <T>Reconnect</T>
                  </span>
                </MenuItem>
                <MenuItem
                  variant="destructive"
                  onClick={() => {
                    setMenuOpen(false);
                    void handleDisconnect(connector.id);
                  }}
                >
                  <UnplugIcon className="size-3.5" />
                  <span>
                    <T>Disconnect</T>
                  </span>
                </MenuItem>
              </MenuPopup>
            </Menu>
          ) : (
            <Button
              aria-label={
                isError
                  ? gt("Reconnect {name}", { name: connector.name })
                  : gt("Connect {name}", { name: connector.name })
              }
              disabled={starting || !authAvailable}
              size="sm-pill"
              onClick={() => void handleConnect(connector)}
            >
              {starting ? <Spinner className="size-4" /> : isError ? <T>Retry</T> : <T>Connect</T>}
            </Button>
          )}
        </div>
      </div>

      {!authAvailable ? (
        <div className="mt-5 rounded-lg border border-border bg-muted px-3.5 py-2.5 text-muted-foreground text-xs">
          <T>Sign in to your Von account to connect apps.</T>
        </div>
      ) : null}

      {errorMessage ? (
        <div className="plugin-reset-in mt-5 flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-error-surface px-3.5 py-2 text-destructive-foreground text-xs">
          <span>{errorMessage}</span>
          <Button
            aria-label={gt("Dismiss error")}
            size="icon-xs"
            variant="ghost"
            onClick={clearError}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : null}

      <div className="connector-showcase-backdrop mt-7 overflow-hidden rounded-2xl p-6 sm:p-8">
        <div className="mx-auto flex max-w-[520px] flex-col gap-3.5">
          {showcase.prompts.map((prompt) => {
            const cardContent = (
              <>
                <span className="text-foreground/90 text-sm leading-relaxed">
                  <span className="mr-1.5 inline-flex align-middle">
                    <ConnectorLogo
                      connector={connector}
                      sizeClass="size-4"
                      fallbackIconClass="size-3"
                    />
                  </span>
                  <span className="mr-1.5 font-semibold text-foreground">{connector.name}</span>
                  <span>{prompt}</span>
                </span>
                {isConnected ? (
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-muted-foreground transition-colors duration-150 group-hover:text-foreground">
                    <ArrowRightIcon className="size-3.5" />
                  </span>
                ) : null}
              </>
            );

            return isConnected ? (
              <button
                key={prompt}
                className="connector-prompt-card group flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3.5 text-left backdrop-blur-md active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                type="button"
                onClick={() => handleUsePrompt(prompt)}
              >
                {cardContent}
              </button>
            ) : (
              <div
                key={prompt}
                className="connector-prompt-card flex w-full cursor-default items-center justify-between gap-4 rounded-xl px-4 py-3.5 text-left backdrop-blur-md"
              >
                {cardContent}
              </div>
            );
          })}
        </div>
      </div>

      <p className="mt-6 text-foreground/90 text-sm leading-relaxed">{showcase.summary}</p>

      <div className="mt-8 flex flex-col gap-1.5">
        <h2 className="font-semibold text-foreground text-sm">
          <T>App</T>
        </h2>
        <p className="text-foreground/85 text-sm">
          {accountLabel ? `${connector.name} (${accountLabel})` : connector.name}
        </p>
      </div>

      <div className="mt-8 flex flex-col">
        <h2 className="mb-3 font-semibold text-foreground text-sm">
          <T>Information</T>
        </h2>

        <div className="border-b border-border">
          <InfoRow label={<T>Capabilities</T>}>
            {getCapabilitiesLabel(gt, connector.permissionMode)}
          </InfoRow>

          {showcase.developer ? (
            <InfoRow label={<T>Developer</T>}>{showcase.developer}</InfoRow>
          ) : null}

          <InfoRow label={<T>Category</T>}>{getCategoryLabel(gt, connector.category)}</InfoRow>

          {relatedSkills.length > 0 && onOpenSkill ? (
            <InfoRow label={<T>Related skills</T>}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {relatedSkills.map((skill) => (
                  <button
                    key={skill.id}
                    className="plugin-control rounded-sm text-sm text-foreground/85 underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-border"
                    type="button"
                    onClick={() => onOpenSkill(skill.id)}
                  >
                    {skill.name}
                  </button>
                ))}
              </div>
            </InfoRow>
          ) : null}

          {showcase.websiteUrl ? (
            <InfoRow label={<T>Website</T>}>
              <button
                aria-label={gt("Open {name} website", { name: connector.name })}
                className="plugin-control inline-flex items-center gap-1.5 rounded-sm text-foreground/85 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                type="button"
                onClick={() => {
                  const url = showcase.websiteUrl;
                  if (url) void ensureLocalApi().shell.openExternal(url);
                }}
              >
                <ExternalLinkIcon className="size-4" />
              </button>
            </InfoRow>
          ) : null}

          <InfoRow label={<T>Status</T>}>
            {isConnected ? (
              <T>Connected</T>
            ) : isError ? (
              <span className="text-destructive">
                <T>Needs reconnect</T>
              </span>
            ) : (
              <T>Not connected</T>
            )}
          </InfoRow>

          {isConnected ? (
            <InfoRow label={<T>Permissions</T>}>
              <div
                role="group"
                aria-label={gt("Permissions")}
                className="inline-flex items-center rounded-lg bg-muted/60 p-0.5"
              >
                {PERMISSION_MODES.map((mode) => {
                  const active = connector.permissionMode === mode;
                  return (
                    <button
                      key={mode}
                      aria-pressed={active}
                      className={`plugin-control cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-border ${
                        active
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                      type="button"
                      onClick={() => void handleSetPermission(connector.id, mode)}
                    >
                      {getPermissionLabel(gt, mode)}
                    </button>
                  );
                })}
              </div>
            </InfoRow>
          ) : null}
        </div>
      </div>

      <p className="mt-8 pb-4 text-muted-foreground text-xs leading-relaxed">
        <T>
          When connected, Von can use this app during chats based on your permission setting.
          Actions that change your data ask for confirmation when set to Ask before writing. Your
          use of connected apps is subject to the provider's own terms and privacy policy. You can
          change permissions or disconnect at any time.
        </T>
      </p>
    </>
  );
}

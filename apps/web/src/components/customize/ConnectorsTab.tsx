import type {
  ConnectorCatalogItem,
  ConnectorCategory,
  ConnectorPermissionMode,
  EnvironmentId,
  SkillSummary,
} from "@von/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  EllipsisIcon,
  MessageSquareIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { customizeAtoms, unwrapCommandResult } from "../../state/customize";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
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
import { Spinner } from "../ui/spinner";
import {
  getCuratedSkills,
  isCuratedSkillInstalled,
  type CuratedSkillDefinition,
} from "./builtinSkills";
import {
  CATEGORY_ORDER,
  ConnectorLogo,
  getCategoryLabel,
  getPermissionLabel,
  readableAccountLabel,
  useConnectorActions,
  type PluginCategoryFilter,
  type PluginStatusFilter,
  type PluginTypeFilter,
} from "./connectorShared";
import { SkillLogo } from "./SkillDetailPage";

const DEFAULT_VISIBLE_PER_SECTION = 8;

type CategoryEntry =
  | { readonly kind: "connector"; readonly connector: ConnectorCatalogItem }
  | { readonly kind: "skill"; readonly skill: CuratedSkillDefinition };

function ConnectorRow({
  connector,
  starting,
  waiting,
  authAvailable,
  onOpen,
  onConnect,
  onCancelWait,
  onSetPermission,
  onDisconnect,
  animateIn = false,
}: {
  readonly connector: ConnectorCatalogItem;
  readonly starting: boolean;
  readonly waiting: boolean;
  readonly authAvailable: boolean;
  readonly onOpen: (connector: ConnectorCatalogItem) => void;
  readonly onConnect: (connector: ConnectorCatalogItem) => void;
  readonly onCancelWait: (connectorId: string) => void;
  readonly onSetPermission: (connectorId: string, mode: ConnectorPermissionMode) => void;
  readonly onDisconnect: (connectorId: string) => void;
  readonly animateIn?: boolean;
}) {
  const gt = useGT();
  const [menuOpen, setMenuOpen] = useState(false);
  const isConnected = connector.status === "connected";
  const isError = connector.status === "error";
  const accountLabel = isConnected ? readableAccountLabel(connector.accountLabel) : null;

  return (
    <div
      className={`plugin-row flex items-center justify-between gap-3 rounded-lg px-2.5 py-2.5${
        animateIn ? " plugin-item-in" : ""
      }`}
    >
      <button
        className="plugin-row-trigger flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        type="button"
        onClick={() => onOpen(connector)}
      >
        <ConnectorLogo connector={connector} sizeClass="size-8" fallbackIconClass="size-4" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium text-foreground text-sm">{connector.name}</span>
            {isConnected ? (
              <span
                aria-label={gt("Connected")}
                className="inline-block size-1.5 shrink-0 rounded-full bg-success"
              />
            ) : isError ? (
              <span
                aria-label={gt("Needs reconnect")}
                className="inline-block size-1.5 shrink-0 rounded-full bg-destructive"
              />
            ) : null}
          </div>
          <p className="truncate text-muted-foreground text-xs leading-snug">
            {accountLabel
              ? accountLabel
              : isError
                ? gt("Connection needs attention")
                : connector.description || gt("Connect {name}", { name: connector.name })}
          </p>
        </div>
      </button>

      {waiting ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button
            aria-label={gt("Reopen sign-in for {name}", { name: connector.name })}
            size="xs"
            variant="outline"
            onClick={() => void onConnect(connector)}
          >
            <Spinner className="size-3" />
            <span>
              <T>Waiting</T>
            </span>
          </Button>
          <Button
            aria-label={gt("Cancel waiting for {name}", { name: connector.name })}
            size="icon-xs"
            variant="ghost"
            onClick={() => onCancelWait(connector.id)}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : isConnected ? (
        <Menu open={menuOpen} onOpenChange={setMenuOpen}>
          <MenuTrigger
            render={
              <Button
                aria-label={gt("Manage {name}", { name: connector.name })}
                size="icon-sm"
                variant="ghost"
              />
            }
          >
            <EllipsisIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup align="end">
            <div className="px-2 py-1 text-2xs font-medium text-muted-foreground">
              <T>Permissions</T>
            </div>
            <MenuRadioGroup
              value={connector.permissionMode}
              onValueChange={(value) => {
                if (value === "read_only" || value === "ask_write" || value === "full_auto") {
                  setMenuOpen(false);
                  onSetPermission(connector.id, value);
                }
              }}
            >
              {(["read_only", "ask_write", "full_auto"] as const).map((mode) => (
                <MenuRadioItem key={mode} value={mode}>
                  <span className="flex items-center justify-between gap-3">
                    <span>{getPermissionLabel(gt, mode)}</span>
                    {connector.permissionMode === mode ? <CheckIcon className="size-3.5" /> : null}
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
            <MenuSeparator />
            <MenuItem
              onClick={() => {
                setMenuOpen(false);
                void onConnect(connector);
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
                void onDisconnect(connector.id);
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
        <span className="connector-plus-wrap inline-flex shrink-0">
          <Button
            aria-label={
              isError
                ? gt("Reconnect {name}", { name: connector.name })
                : gt("Connect {name}", { name: connector.name })
            }
            disabled={starting || !authAvailable}
            size="icon-sm"
            variant="ghost"
            onClick={() => void onConnect(connector)}
          >
            {starting ? (
              <Spinner className="size-3.5" />
            ) : isError ? (
              <RefreshCwIcon className="size-3.5" />
            ) : (
              <PlusIcon className="size-4" />
            )}
          </Button>
        </span>
      )}
    </div>
  );
}

function SkillRow({
  skill,
  installed,
  busy,
  onOpen,
  onInstall,
  onRemove,
  onTry,
  animateIn = false,
}: {
  readonly skill: CuratedSkillDefinition;
  readonly installed: boolean;
  readonly busy: boolean;
  readonly onOpen: (skillId: string) => void;
  readonly onInstall: (skill: CuratedSkillDefinition) => void;
  readonly onRemove: (skill: CuratedSkillDefinition) => void;
  readonly onTry: (skill: CuratedSkillDefinition) => void;
  readonly animateIn?: boolean;
}) {
  const gt = useGT();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div
      className={`plugin-row flex items-center justify-between gap-3 rounded-lg px-2.5 py-2.5${
        animateIn ? " plugin-item-in" : ""
      }`}
    >
      <button
        className="plugin-row-trigger flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        type="button"
        onClick={() => onOpen(skill.id)}
      >
        <SkillLogo skill={skill} sizeClass="size-8" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium text-foreground text-sm">{skill.name}</span>
            {installed ? (
              <span
                aria-label={gt("Installed")}
                className="inline-block size-1.5 shrink-0 rounded-full bg-success"
              />
            ) : null}
          </div>
          <p className="truncate text-muted-foreground text-xs leading-snug">{skill.description}</p>
        </div>
      </button>

      {installed ? (
        <Menu open={menuOpen} onOpenChange={setMenuOpen}>
          <MenuTrigger
            render={
              <Button
                aria-label={gt("Manage {name}", { name: skill.name })}
                size="icon-sm"
                variant="ghost"
              />
            }
          >
            <EllipsisIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem
              onClick={() => {
                setMenuOpen(false);
                onTry(skill);
              }}
            >
              <MessageSquareIcon className="size-3.5" />
              <span>
                <T>Try in chat</T>
              </span>
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              variant="destructive"
              onClick={() => {
                setMenuOpen(false);
                onRemove(skill);
              }}
            >
              <Trash2Icon className="size-3.5" />
              <span>
                <T>Remove</T>
              </span>
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : (
        <span className="connector-plus-wrap inline-flex shrink-0">
          <Button
            aria-label={gt("Add {name}", { name: skill.name })}
            disabled={busy}
            size="icon-sm"
            variant="ghost"
            onClick={() => onInstall(skill)}
          >
            {busy ? <Spinner className="size-3.5" /> : <PlusIcon className="size-4" />}
          </Button>
        </span>
      )}
    </div>
  );
}

export function ConnectorsTab({
  environmentId,
  searchQuery,
  typeFilter = "all",
  statusFilter = "all",
  categoryFilter = "all",
  onSelectConnector,
  onSelectSkill,
}: {
  readonly environmentId: EnvironmentId;
  readonly searchQuery: string;
  readonly typeFilter?: PluginTypeFilter;
  readonly statusFilter?: PluginStatusFilter;
  readonly categoryFilter?: PluginCategoryFilter;
  readonly onSelectConnector: (connector: ConnectorCatalogItem) => void;
  readonly onSelectSkill: (skillId: string) => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const query = useEnvironmentQuery(customizeAtoms.connectorsList({ environmentId, input: {} }));
  const skillsQuery = useEnvironmentQuery(customizeAtoms.skillsList({ environmentId, input: {} }));
  const importSkillCmd = useAtomCommand(customizeAtoms.importSkill, { label: "install skill" });
  const deleteSkillCmd = useAtomCommand(customizeAtoms.deleteSkill, { label: "remove skill" });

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

  const [expandedCategories, setExpandedCategories] = useState<ReadonlySet<ConnectorCategory>>(
    () => new Set(),
  );
  const [busySkillIds, setBusySkillIds] = useState<ReadonlySet<string>>(() => new Set());
  const [skillError, setSkillError] = useState<string | null>(null);

  const connectors = query.data?.connectors ?? [];
  const installedSkills: ReadonlyArray<SkillSummary> = skillsQuery.data?.skills ?? [];
  const authAvailable = query.data?.hasApiKey ?? true;
  const needle = searchQuery.trim().toLowerCase();

  const curatedSkills = getCuratedSkills();

  const filteredConnectors =
    typeFilter === "skills"
      ? []
      : connectors.filter((item) => {
          if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
          if (!needle) return true;
          return (
            item.name.toLowerCase().includes(needle) ||
            item.description.toLowerCase().includes(needle) ||
            item.composioToolkitSlug.toLowerCase().includes(needle)
          );
        });

  const filteredSkills =
    typeFilter === "apps"
      ? []
      : curatedSkills.filter((skill) => {
          if (categoryFilter !== "all" && skill.category !== categoryFilter) return false;
          if (!needle) return true;
          return (
            skill.name.toLowerCase().includes(needle) ||
            skill.skillSlug.toLowerCase().includes(needle) ||
            skill.author.toLowerCase().includes(needle) ||
            skill.description.toLowerCase().includes(needle)
          );
        });

  const connectedItems =
    statusFilter === "not_connected"
      ? []
      : filteredConnectors.filter((item) => item.status === "connected");
  const availableConnectors =
    statusFilter === "connected"
      ? []
      : filteredConnectors.filter((item) => item.status !== "connected");

  const installedCuratedSkills =
    statusFilter === "not_connected"
      ? []
      : filteredSkills.filter((skill) => isCuratedSkillInstalled(skill, installedSkills));
  const availableSkills =
    statusFilter === "connected"
      ? []
      : filteredSkills.filter((skill) => !isCuratedSkillInstalled(skill, installedSkills));

  const hasActiveFilters =
    typeFilter !== "all" || statusFilter !== "all" || categoryFilter !== "all";

  const groupedSections = CATEGORY_ORDER.map((cat) => {
    const entries: Array<CategoryEntry> = [
      ...availableSkills
        .filter((skill) => skill.category === cat)
        .map((skill): CategoryEntry => ({ kind: "skill", skill })),
      ...availableConnectors
        .filter((connector) => connector.category === cat)
        .map((connector): CategoryEntry => ({ kind: "connector", connector })),
    ];
    return { category: cat, items: entries };
  }).filter((section) => section.items.length > 0);

  const handleInstallSkill = async (skill: CuratedSkillDefinition) => {
    setSkillError(null);
    setBusySkillIds((prev) => new Set(prev).add(skill.id));
    const res = unwrapCommandResult(
      await importSkillCmd({
        environmentId,
        input: { url: skill.sourceUrl, scope: "global", confirm: true },
      }),
    );
    setBusySkillIds((prev) => {
      const next = new Set(prev);
      next.delete(skill.id);
      return next;
    });
    if (!res.ok) setSkillError(res.message);
  };

  const handleRemoveSkill = async (skill: CuratedSkillDefinition) => {
    const record = installedSkills.find(
      (item) =>
        (item.sourceUrl && item.sourceUrl.toLowerCase() === skill.sourceUrl.toLowerCase()) ||
        item.name.trim().toLowerCase() === skill.skillSlug.toLowerCase(),
    );
    if (!record) return;
    setSkillError(null);
    setBusySkillIds((prev) => new Set(prev).add(skill.id));
    const res = unwrapCommandResult(
      await deleteSkillCmd({ environmentId, input: { skillId: record.id } }),
    );
    setBusySkillIds((prev) => {
      const next = new Set(prev);
      next.delete(skill.id);
      return next;
    });
    if (!res.ok) setSkillError(res.message);
  };

  const handleTrySkill = (skill: CuratedSkillDefinition) => {
    void navigate({
      href: `/new?prompt=${encodeURIComponent(skill.prompts[0])}`,
    });
  };

  const toggleExpandCategory = (cat: ConnectorCategory) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const activeError = errorMessage ?? skillError;
  const hasConnectedOrInstalled = connectedItems.length > 0 || installedCuratedSkills.length > 0;
  const filterKey = `${typeFilter}:${statusFilter}:${categoryFilter}`;

  return (
    <div className="flex flex-col gap-5">
      {!query.isPending && !authAvailable ? (
        <div className="rounded-lg border border-border bg-muted/35 px-3.5 py-2.5 text-muted-foreground text-xs">
          <T>Sign in to your Von account to connect apps.</T>
        </div>
      ) : null}

      {activeError ? (
        <div className="plugin-reset-in flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive text-xs">
          <span>{activeError}</span>
          <Button
            aria-label={gt("Dismiss error")}
            size="icon-xs"
            variant="ghost"
            onClick={() => {
              clearError();
              setSkillError(null);
            }}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : null}

      {query.isPending && connectors.length === 0 ? (
        <div className="plugin-filter-dissolve flex items-center justify-center py-14 text-muted-foreground text-sm">
          <Spinner className="mr-2 size-4" />
          <span>
            <T>Loading plugins...</T>
          </span>
        </div>
      ) : !hasConnectedOrInstalled && groupedSections.length === 0 ? (
        <div
          key={`${filterKey}:empty`}
          className="plugin-filter-dissolve rounded-xl border border-dashed border-border py-12 text-center text-muted-foreground text-sm"
        >
          {hasActiveFilters ? (
            <T>No plugins match your filters.</T>
          ) : (
            <T>No plugins match your search.</T>
          )}
        </div>
      ) : (
        <div key={filterKey} className="plugin-filter-dissolve flex flex-col gap-6">
          {hasConnectedOrInstalled ? (
            <section className="flex flex-col gap-1.5">
              <h2 className="px-2.5 font-medium text-2xs text-muted-foreground/80 uppercase tracking-wide">
                <T>Connected</T>
              </h2>
              <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 md:grid-cols-2">
                {connectedItems.map((connector) => (
                  <ConnectorRow
                    key={connector.id}
                    authAvailable={authAvailable}
                    connector={connector}
                    starting={startingIds.has(connector.id)}
                    waiting={waitingIds.has(connector.id)}
                    onCancelWait={stopWaiting}
                    onConnect={handleConnect}
                    onDisconnect={handleDisconnect}
                    onOpen={onSelectConnector}
                    onSetPermission={handleSetPermission}
                  />
                ))}
                {installedCuratedSkills.map((skill) => (
                  <SkillRow
                    key={`skill:${skill.id}`}
                    busy={busySkillIds.has(skill.id)}
                    installed
                    skill={skill}
                    onInstall={(s) => void handleInstallSkill(s)}
                    onOpen={onSelectSkill}
                    onRemove={(s) => void handleRemoveSkill(s)}
                    onTry={handleTrySkill}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {groupedSections.map((section) => {
            const isExpanded =
              Boolean(needle) ||
              categoryFilter !== "all" ||
              expandedCategories.has(section.category);
            const visibleItems = isExpanded
              ? section.items
              : section.items.slice(0, DEFAULT_VISIBLE_PER_SECTION);
            const remainingCount = section.items.length - visibleItems.length;

            return (
              <section key={section.category} className="flex flex-col gap-1.5">
                <h2 className="px-2.5 font-medium text-2xs text-muted-foreground/80 uppercase tracking-wide">
                  {getCategoryLabel(gt, section.category)}
                </h2>
                <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 md:grid-cols-2">
                  {visibleItems.map((item, idx) => {
                    const animateIn =
                      !needle &&
                      categoryFilter === "all" &&
                      expandedCategories.has(section.category) &&
                      idx >= DEFAULT_VISIBLE_PER_SECTION;
                    return item.kind === "connector" ? (
                      <ConnectorRow
                        key={item.connector.id}
                        animateIn={animateIn}
                        authAvailable={authAvailable}
                        connector={item.connector}
                        starting={startingIds.has(item.connector.id)}
                        waiting={waitingIds.has(item.connector.id)}
                        onCancelWait={stopWaiting}
                        onConnect={handleConnect}
                        onDisconnect={handleDisconnect}
                        onOpen={onSelectConnector}
                        onSetPermission={handleSetPermission}
                      />
                    ) : (
                      <SkillRow
                        key={`skill:${item.skill.id}`}
                        animateIn={animateIn}
                        busy={busySkillIds.has(item.skill.id)}
                        installed={false}
                        skill={item.skill}
                        onInstall={(s) => void handleInstallSkill(s)}
                        onOpen={onSelectSkill}
                        onRemove={(s) => void handleRemoveSkill(s)}
                        onTry={handleTrySkill}
                      />
                    );
                  })}
                </div>
                {!needle &&
                categoryFilter === "all" &&
                section.items.length > DEFAULT_VISIBLE_PER_SECTION ? (
                  <div className="px-2.5">
                    <button
                      className="plugin-control cursor-pointer rounded-md px-1 py-0.5 text-muted-foreground text-xs hover:text-foreground"
                      type="button"
                      onClick={() => toggleExpandCategory(section.category)}
                    >
                      {remainingCount > 0
                        ? gt("Show {count} more", { count: remainingCount })
                        : gt("Show less")}
                    </button>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

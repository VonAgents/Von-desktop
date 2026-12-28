import type { DraftId } from "~/stores/composerDraftStore";
import { useComposerDraftStore } from "~/stores/composerDraftStore";
import { resolveEnvironmentMachineKind, type ScopedProjectRef } from "@von/contracts";
import { scopedProjectKey, scopeProjectRef } from "@von/client-runtime/environment";
import { isScratchProject } from "@von/client-runtime/state/projects";
import { T, useGT } from "gt-react";
import { ChevronDownIcon, FolderIcon, FolderPlusIcon, MessageSquareIcon } from "lucide-react";
import { useAtomValue } from "@effect/atom-react";
import { useRef, useState } from "react";

import { useChatSideMode } from "~/chat-side/mode/useChatSideMode";
import {
  NewNotebookDialog,
  type NewNotebookOptions,
} from "~/chat-side/notebooks/NewNotebookDialog";
import { useCreateNotebook } from "~/chat-side/notebooks/useCreateNotebook";
import { contextMenuSourceOf } from "~/utils/contextMenuSource";
import { shortcutLabelForCommand } from "~/utils/keybindings";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { openCreateProjectDialog } from "~/components/dialogs/CreateProjectDialog";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useOrderWhileOpen } from "~/hooks/useOrderWhileOpen";
import { useProjectContextMenu } from "~/hooks/useProjectContextMenu";
import { useProjectPin } from "~/hooks/useProjectGroupUpdate";
import { moveDraftToProject } from "~/lib/moveDraftToProject";
import { useScratchProject } from "~/hooks/useScratchProject";
import { isTriagePrompt } from "@von/shared/triagePrompt";
import { pickableProjectGroups } from "@von/client-runtime/state/project-grouping";
import {
  buildSidebarProjectPickerEntries,
  projectGroupsSpanEnvironments,
} from "~/utils/sidebarProjectGrouping";
import { useProjects } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { ProjectEnvironmentBadge } from "../../project/ProjectEnvironmentBadge";
import { ProjectFavicon } from "../../project/ProjectFavicon";
import { isProjectPinShortcut, ProjectPinButton } from "../../project/ProjectPinButton";
import { useSortedProjectGroups } from "../../command-palette/CommandPaletteLookups";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
  useComboboxFilter,
} from "../../ui/combobox";
import { Tooltip, TooltipPopup, TooltipScrollDismissArea, TooltipTrigger } from "../../ui/tooltip";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { InlineButton } from "../../ui/button";
import { DraftProjectName } from "./DraftProjectName";
import { DeckLogoMark } from "../../common/DeckAppIcon";
import { TriageDraftHero } from "./TriageDraftHero";

const ADD_PROJECT_VALUE = "add-project";
const NO_NOTEBOOK_VALUE = "no-notebook";

interface PickerItem {
  readonly value: string;
  readonly label: string;
}

interface DraftHeroHeadlineProps {
  readonly draftId: DraftId | null;
  readonly activeProjectRef: ScopedProjectRef | null;
  readonly activeProjectTitle: string | null;
}

export function DraftHeroHeadline({
  draftId,
  activeProjectRef,
  activeProjectTitle,
}: DraftHeroHeadlineProps) {
  const gt = useGT();
  const projects = useProjects();
  const { available, mode } = useChatSideMode();
  const chatMode = available && mode === "chat";
  const createNotebook = useCreateNotebook();
  const [newNotebookOpen, setNewNotebookOpen] = useState(false);
  const [newNotebookPending, setNewNotebookPending] = useState(false);
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  // A boolean, so typing in a draft does not re-render the hero.
  const isTriageDraftPrompt = useComposerDraftStore((store) =>
    draftId ? isTriagePrompt(store.getComposerDraft(draftId)?.prompt ?? "") : false,
  );
  const openProjectContextMenu = useProjectContextMenu();
  const openAddProject = () => {
    openCreateProjectDialog({ draftId });
  };
  const { scratchEnvironmentId, scratchWorkspaceRootFor, openScratchProject } = useScratchProject();
  const openProjectDraft = useNewThreadHandler();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const pickerFilter = useComboboxFilter();
  const highlightedPickerValueRef = useRef<string | null>(null);
  const { canPinProjectGroup, toggleProjectGroupPin } = useProjectPin();

  const environmentLabelById = new Map(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  const projectGroups = useSortedProjectGroups(environmentLabelById);
  const showProjectEnvironments = projectGroupsSpanEnvironments(projectGroups);
  const environmentMachineById = new Map(
    environments.map(
      (environment) =>
        [
          environment.environmentId,
          resolveEnvironmentMachineKind(environment.serverConfig),
        ] as const,
    ),
  );
  const projectPickerEntries = buildSidebarProjectPickerEntries({
    groups: pickableProjectGroups(projectGroups),
    preferredProjectRef: activeProjectRef,
  });
  const projectEntryByKey = new Map(
    projectPickerEntries.map((entry) => [entry.group.projectKey, entry] as const),
  );
  const activeProjectGroup =
    activeProjectRef === null
      ? null
      : (projectGroups.find((group) =>
          group.memberProjectRefs.some(
            (projectRef) => scopedProjectKey(projectRef) === scopedProjectKey(activeProjectRef),
          ),
        ) ?? null);
  const activeProjectKey = activeProjectGroup?.projectKey ?? "";
  const hasResolvedProject = activeProjectTitle !== null;
  const canChooseProject = projectPickerEntries.length > 0;
  const shouldShowProjectMenu = true;
  const menuEntries = projectPickerEntries.filter(
    ({ targetProject }) =>
      !isScratchProject(targetProject, scratchWorkspaceRootFor(targetProject.environmentId)),
  );
  const activeProject =
    activeProjectRef === null
      ? null
      : (projects.find(
          (project) =>
            project.environmentId === activeProjectRef.environmentId &&
            project.id === activeProjectRef.projectId,
        ) ?? null);
  const scratchTargetEnvironmentId = scratchEnvironmentId(activeProjectRef?.environmentId ?? null);
  const scratchWorkspaceRoot = scratchWorkspaceRootFor(scratchTargetEnvironmentId);
  const isScratchDraft =
    activeProject !== null &&
    isScratchProject(activeProject, scratchWorkspaceRootFor(activeProject.environmentId));

  // Pinning from a row keeps rows in place while the picker is open.
  const pickerItems: readonly PickerItem[] = useOrderWhileOpen(
    [
      ...(chatMode && scratchWorkspaceRoot !== null
        ? [{ value: NO_NOTEBOOK_VALUE, label: gt("No notebook") }]
        : []),
      ...menuEntries.map(({ group }) => ({ value: group.projectKey, label: group.displayName })),
      { value: ADD_PROJECT_VALUE, label: gt(chatMode ? "New notebook" : "Add project") },
    ],
    (item) => item.value,
    pickerOpen,
  );
  const pickerSearch = pickerQuery.trim();
  const filteredPickerItems =
    pickerSearch.length === 0
      ? pickerItems
      : pickerItems.filter(
          (item) =>
            item.value !== ADD_PROJECT_VALUE &&
            pickerFilter.contains(item, pickerSearch, (candidate) => candidate.label),
        );
  const selectedPickerItem =
    (chatMode && isScratchDraft
      ? pickerItems.find((item) => item.value === NO_NOTEBOOK_VALUE)
      : pickerItems.find((item) => item.value === activeProjectKey)) ?? null;

  // The picker can change the draft's target while the no-project home is
  // still being opened; a stale continuation must not retarget it again. Picking
  // a project clears the pending request, and the draft session is compared
  // against the store when the scratch project arrives.
  const pendingScratchRef = useRef<symbol | null>(null);
  const draftTargetKey = () => {
    const session = draftId ? useComposerDraftStore.getState().getDraftSession(draftId) : null;
    return session
      ? `${session.environmentId}:${session.projectId}:${session.logicalProjectKey}`
      : null;
  };
  const selectProject = (project: (typeof projects)[number]) => {
    if (!draftId) {
      return;
    }
    pendingScratchRef.current = null;
    if (!moveDraftToProject(draftId, project)) {
      void openProjectDraft(scopeProjectRef(project.environmentId, project.id));
    }
  };
  const startScratch = async (): Promise<boolean> => {
    if (scratchTargetEnvironmentId === null || isScratchDraft) {
      return false;
    }
    const request = Symbol("scratch");
    pendingScratchRef.current = request;
    const requestedTarget = draftTargetKey();
    const project = await openScratchProject(scratchTargetEnvironmentId);
    if (!project || pendingScratchRef.current !== request || draftTargetKey() !== requestedTarget) {
      return false;
    }
    pendingScratchRef.current = null;
    selectProject(project);
    return true;
  };

  const inlineHeroPicker = hasResolvedProject && !isScratchDraft;

  const projectSelector = shouldShowProjectMenu ? (
    <Combobox
      items={pickerItems}
      filteredItems={filteredPickerItems}
      autoHighlight
      itemToStringLabel={(item) => item.label}
      isItemEqualToValue={(a, b) => a.value === b.value}
      open={pickerOpen}
      onItemHighlighted={(item) => {
        highlightedPickerValueRef.current = item?.value ?? null;
      }}
      onOpenChange={(open) => {
        setPickerOpen(open);
        setPickerQuery("");
      }}
      value={selectedPickerItem}
      onValueChange={(item) => {
        if (!item) return;
        setPickerOpen(false);
        if (item.value === ADD_PROJECT_VALUE) {
          if (chatMode) {
            setNewNotebookOpen(true);
          } else {
            openAddProject();
          }
          return;
        }
        if (item.value === NO_NOTEBOOK_VALUE) {
          void startScratch();
          return;
        }
        const entry = projectEntryByKey.get(item.value);
        if (!entry || item.value === activeProjectKey) {
          return;
        }
        selectProject(entry.targetProject);
      }}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <ComboboxTrigger
              data-draft-project-trigger=""
              render={
                <button
                  type="button"
                  className={
                    inlineHeroPicker
                      ? "pointer-events-auto inline-flex min-w-0 max-w-full cursor-pointer items-baseline border-foreground/40 border-b border-dotted pb-px align-baseline font-display font-normal text-2xl text-foreground tracking-display-sm outline-none transition-colors duration-150 ease-out hover:border-foreground/85 focus-visible:border-foreground/85 data-popup-open:border-foreground/85 motion-reduce:transition-none"
                      : "group/project-trigger pointer-events-auto inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-muted-foreground text-sm outline-none transition-colors duration-150 ease-out hover:bg-foreground/[0.06] hover:text-foreground focus-visible:bg-foreground/[0.06] focus-visible:text-foreground data-popup-open:bg-foreground/[0.06] data-popup-open:text-foreground motion-reduce:transition-none"
                  }
                />
              }
            />
          }
        >
          {chatMode && isScratchDraft ? (
            <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          ) : null}
          <DraftProjectName
            value={
              isScratchDraft
                ? gt(chatMode ? "No notebook" : "No project")
                : (activeProjectTitle ?? gt(chatMode ? "Choose a notebook" : "Choose a project"))
            }
            singleLine
          />
          {inlineHeroPicker ? null : (
            <ChevronDownIcon
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground/70 transition-[transform,color] duration-150 ease-out group-hover/project-trigger:text-foreground/80 group-data-popup-open/project-trigger:rotate-180 group-data-popup-open/project-trigger:text-foreground/80 motion-reduce:transition-none"
            />
          )}
        </TooltipTrigger>
        {activeProjectTitle && !isScratchDraft ? (
          <TooltipPopup side="top">{activeProjectTitle}</TooltipPopup>
        ) : null}
      </Tooltip>
      <ComboboxPopup
        align="center"
        className="w-72 overflow-hidden"
        render={<TooltipScrollDismissArea holdPositionOnExit />}
      >
        <ComboboxSearchInput
          aria-label={gt(chatMode ? "Search notebooks" : "Search projects")}
          placeholder={gt(chatMode ? "Search notebooks..." : "Search projects...")}
          value={pickerQuery}
          onChange={(event) => setPickerQuery(event.target.value)}
          onKeyDown={(event) => {
            const highlighted = highlightedPickerValueRef.current;
            const group = highlighted ? projectEntryByKey.get(highlighted)?.group : undefined;
            if (!group || !canPinProjectGroup(group) || !isProjectPinShortcut(event, keybindings)) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            toggleProjectGroupPin(group);
          }}
        />
        <ComboboxEmpty>
          {chatMode ? <T>No matching notebooks.</T> : <T>No matching projects.</T>}
        </ComboboxEmpty>
        <ComboboxList>
          {(item: PickerItem) => {
            const entry = projectEntryByKey.get(item.value);
            return (
              <ComboboxItem
                key={item.value}
                hideIndicator
                value={item}
                onContextMenu={
                  entry
                    ? (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        openProjectContextMenu({
                          group: entry.group,
                          position: { x: event.clientX, y: event.clientY },
                          source: contextMenuSourceOf(event),
                          onNewThread: () => {
                            setPickerOpen(false);
                            void openProjectDraft(
                              scopeProjectRef(
                                entry.targetProject.environmentId,
                                entry.targetProject.id,
                              ),
                            );
                          },
                        });
                      }
                    : undefined
                }
              >
                {item.value === ADD_PROJECT_VALUE ? (
                  <FolderPlusIcon className="size-4 shrink-0" />
                ) : item.value === NO_NOTEBOOK_VALUE ? (
                  <MessageSquareIcon className="size-4 shrink-0 text-muted-foreground" />
                ) : entry ? (
                  chatMode ? (
                    <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ProjectFavicon project={entry.group} className="size-4 shrink-0" />
                  )
                ) : null}
                <SharedTooltipTrigger
                  render={<span className="min-w-0 flex-1 text-sm" />}
                  label={item.label}
                >
                  <DraftProjectName value={item.label} />
                </SharedTooltipTrigger>
                {entry && canPinProjectGroup(entry.group) ? (
                  <ProjectPinButton
                    name={entry.group.displayName}
                    pinned={entry.group.pinned}
                    shortcutLabel={shortcutLabelForCommand(keybindings, "thread.pin")}
                    onToggle={() => toggleProjectGroupPin(entry.group)}
                  />
                ) : null}
                {entry && showProjectEnvironments ? (
                  <ProjectEnvironmentBadge
                    group={entry.group}
                    primaryEnvironmentId={primaryEnvironmentId}
                    machineByEnvironmentId={environmentMachineById}
                  />
                ) : null}
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  ) : (
    <button
      type="button"
      onClick={openAddProject}
      className="pointer-events-auto inline min-w-0 max-w-full cursor-pointer border-muted-foreground/35 border-b border-dotted text-muted-foreground/60 transition-colors hover:border-muted-foreground/60 hover:text-muted-foreground/80 focus-visible:rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <DraftProjectName value={activeProjectTitle ?? gt("Add a project")} singleLine />
    </button>
  );

  const noProjectShortcut = shortcutLabelForCommand(keybindings, "chat.newWithoutProject");
  const orStartWithoutProject =
    chatMode &&
    scratchWorkspaceRoot !== null &&
    !isScratchDraft &&
    (hasResolvedProject || canChooseProject) ? (
      <Tooltip>
        <TooltipTrigger
          render={
            <InlineButton
              tone="muted"
              className="pointer-events-auto"
              onClick={() =>
                void startScratch().then((started) => {
                  if (started) {
                    document.querySelector<HTMLElement>("[data-draft-project-trigger]")?.focus();
                  }
                })
              }
            />
          }
        >
          {chatMode ? <T>or start without a notebook</T> : <T>or start without a project</T>}
        </TooltipTrigger>
        {noProjectShortcut ? <TooltipPopup side="bottom">{noProjectShortcut}</TooltipPopup> : null}
      </Tooltip>
    ) : null;

  if (isScratchDraft && isTriageDraftPrompt) {
    const environment = environments.find(
      (entry) => entry.environmentId === activeProject.environmentId,
    );
    return (
      <TriageDraftHero
        machineLabel={environment?.label ?? null}
        serverVersion={environment?.serverConfig?.environment.serverVersion ?? null}
      />
    );
  }

  const handleCreateNotebook = async (options: NewNotebookOptions) => {
    const environmentId =
      activeProjectRef?.environmentId ?? projectGroups[0]?.environmentId ?? primaryEnvironmentId;
    if (environmentId === undefined || environmentId === null) return;
    setNewNotebookPending(true);
    const projectId = await createNotebook(environmentId, options);
    setNewNotebookPending(false);
    if (projectId === null) return;
    setNewNotebookOpen(false);
    void openProjectDraft(scopeProjectRef(environmentId, projectId));
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      <h1 className="flex w-full items-center justify-center gap-3 text-center font-display font-normal text-2xl text-foreground tracking-display-sm">
        <DeckLogoMark className="size-7 shrink-0 sm:size-8" />
        <span className="flex min-w-0 flex-wrap items-baseline justify-center gap-x-1.5 gap-y-1">
          {inlineHeroPicker ? (
            <>
              <span>
                <T>What should we do today in</T>
              </span>
              {projectSelector}
            </>
          ) : (
            <T>What should we do today?</T>
          )}
        </span>
      </h1>
      {inlineHeroPicker ? (
        orStartWithoutProject ? (
          <p className="mt-2 flex h-5 w-full items-center justify-center text-xs text-muted-foreground">
            {orStartWithoutProject}
          </p>
        ) : null
      ) : chatMode && scratchWorkspaceRoot !== null ? (
        <p className="mt-2 flex h-6 w-full items-center justify-center text-sm">
          {isScratchDraft ? projectSelector : orStartWithoutProject}
        </p>
      ) : canChooseProject ? (
        <p className="mt-2 flex h-6 w-full items-center justify-center text-sm text-muted-foreground">
          {projectSelector}
        </p>
      ) : null}
      {newNotebookOpen ? (
        <NewNotebookDialog
          pending={newNotebookPending}
          environmentId={
            activeProjectRef?.environmentId ??
            projectGroups[0]?.environmentId ??
            primaryEnvironmentId ??
            null
          }
          onCreate={(options) => {
            void handleCreateNotebook(options);
          }}
          onOpenChange={setNewNotebookOpen}
        />
      ) : null}
    </div>
  );
}

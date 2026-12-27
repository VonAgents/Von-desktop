import type { OrchestrationV2PlanStep } from "@von/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, ListEndIcon, ListTodoIcon } from "lucide-react";
import { memo, useId, useState, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { ComposerTasksMenu } from "./ComposerTasksMenu";
import {
  ComposerTopTrayContext,
  type ComposerTopTrayContextValue,
  type ComposerTopTrayTab,
} from "./ComposerTopTrayContext";

interface TodoListData {
  readonly id: string;
  readonly steps: ReadonlyArray<OrchestrationV2PlanStep>;
  readonly explanation?: string | undefined;
}

export const ComposerTopTray = memo(function ComposerTopTray(props: {
  readonly activeTodoList: TodoListData | null;
  readonly tasksMinimized: boolean;
  readonly onToggleTasksMinimized: () => void;
  readonly queuedPrompts: ReactNode | null;
  readonly commandMenuOpen: boolean;
}) {
  const { activeTodoList, tasksMinimized, onToggleTasksMinimized, queuedPrompts, commandMenuOpen } =
    props;
  const gt = useGT();
  const tasksPanelId = useId();
  const queuedPanelId = useId();

  const hasTasks = activeTodoList !== null;
  const hasQueued = queuedPrompts !== null;

  const [activeTab, setActiveTab] = useState<ComposerTopTrayTab>("tasks");
  const [collapsed, setCollapsed] = useState(false);
  const [queuedCount, setQueuedCount] = useState<number | null>(null);
  const [prevHasQueued, setPrevHasQueued] = useState(hasQueued);

  if (prevHasQueued !== hasQueued) {
    setPrevHasQueued(hasQueued);
    if (hasQueued && hasTasks) {
      setActiveTab("queued");
      setCollapsed(false);
    } else if (!hasQueued && hasTasks) {
      setActiveTab("tasks");
    }
    if (!hasQueued) setQueuedCount(null);
  }

  const requestQueuedExpand = () => {
    setActiveTab("queued");
    setCollapsed(false);
  };

  if (!hasTasks && !hasQueued) return null;

  const showBothTabs = hasTasks && hasQueued && queuedCount !== 0;
  const currentTab: ComposerTopTrayTab = showBothTabs ? activeTab : hasTasks ? "tasks" : "queued";

  const embeddedTrayContext: ComposerTopTrayContextValue = {
    embedded: true,
    onReportQueuedCount: setQueuedCount,
    onRequestQueuedExpand: requestQueuedExpand,
  };

  const standaloneQueuedContext: ComposerTopTrayContextValue = {
    embedded: false,
    collapsedForMenu: commandMenuOpen,
    onReportQueuedCount: setQueuedCount,
  };

  if (!showBothTabs) {
    if (hasTasks && activeTodoList) {
      return (
        <>
          {hasQueued ? (
            <div className="hidden">
              <ComposerTopTrayContext value={embeddedTrayContext}>
                {queuedPrompts}
              </ComposerTopTrayContext>
            </div>
          ) : null}
          <ComposerTasksMenu
            steps={activeTodoList.steps}
            {...(activeTodoList.explanation ? { explanation: activeTodoList.explanation } : {})}
            minimized={tasksMinimized || commandMenuOpen}
            onToggleMinimized={onToggleTasksMinimized}
          />
        </>
      );
    }
    return (
      <ComposerTopTrayContext value={standaloneQueuedContext}>
        {queuedPrompts}
      </ComposerTopTrayContext>
    );
  }

  const doneCount = activeTodoList.steps.filter((step) => step.status === "completed").length;
  const totalCount = activeTodoList.steps.length;
  const bodyHidden = collapsed || commandMenuOpen;

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setActiveTab((current) => (current === "tasks" ? "queued" : "tasks"));
  };

  const tabClassName = (selected: boolean) =>
    cn(
      "inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-t-lg border px-3 py-1.5 font-medium text-xs outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60",
      selected
        ? bodyHidden
          ? "border-transparent bg-foreground/6 text-foreground"
          : "relative -mb-px border-border/70 border-b-0 bg-(--chat-composer-glass-surface) text-foreground"
        : "border-transparent text-muted-foreground hover:bg-foreground/4 hover:text-foreground",
    );

  return (
    <div
      data-composer-top-tray="true"
      className="oc-composer-radius oc-composer-raised oc-composer-outline relative z-10 mb-2 flex min-h-0 w-full flex-col overflow-hidden bg-(--chat-composer-glass-surface) text-foreground text-xs/4 [--composer-banner-icon-column:--spacing(6)] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit]"
    >
      <div
        className={cn(
          "flex items-end justify-between gap-2 bg-foreground/3 px-2 pt-1.5",
          !bodyHidden && "border-b border-border/60",
        )}
      >
        <div
          role="tablist"
          aria-label={gt("Composer items")}
          className="flex min-w-0 items-end gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === "tasks"}
            aria-controls={tasksPanelId}
            className={tabClassName(currentTab === "tasks")}
            onPointerDown={(event) => event.preventDefault()}
            onKeyDown={handleTabKeyDown}
            onClick={() => {
              if (currentTab === "tasks" && !collapsed) {
                setCollapsed(true);
              } else {
                setActiveTab("tasks");
                setCollapsed(false);
              }
            }}
          >
            <ListTodoIcon className="size-3.5 shrink-0" aria-hidden />
            <span>{gt("Tasks", { $context: "noun, agent task list header" })}</span>
            <span className="font-normal text-muted-foreground tabular-nums">
              {doneCount}/{totalCount}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={currentTab === "queued"}
            aria-controls={queuedPanelId}
            className={tabClassName(currentTab === "queued")}
            onPointerDown={(event) => event.preventDefault()}
            onKeyDown={handleTabKeyDown}
            onClick={() => {
              if (currentTab === "queued" && !collapsed) {
                setCollapsed(true);
              } else {
                setActiveTab("queued");
                setCollapsed(false);
              }
            }}
          >
            <ListEndIcon className="size-3.5 shrink-0" aria-hidden />
            <span>{gt("Queued", { $context: "noun, queued prompt stack header" })}</span>
            {queuedCount !== null ? (
              <span className="font-normal text-muted-foreground tabular-nums">{queuedCount}</span>
            ) : null}
          </button>
        </div>
        <button
          type="button"
          aria-label={collapsed ? gt("Expand panel") : gt("Collapse panel")}
          aria-expanded={!bodyHidden}
          className="mb-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronDownIcon
            className={cn(
              "size-3.5 transition-transform duration-200 ease-out",
              bodyHidden && "-rotate-180",
            )}
          />
        </button>
      </div>
      <div id={tasksPanelId} role="tabpanel" hidden={bodyHidden || currentTab !== "tasks"}>
        {!bodyHidden && currentTab === "tasks" ? (
          <ComposerTasksMenu
            embedded
            steps={activeTodoList.steps}
            {...(activeTodoList.explanation ? { explanation: activeTodoList.explanation } : {})}
            minimized={false}
            onToggleMinimized={onToggleTasksMinimized}
          />
        ) : null}
      </div>
      <div id={queuedPanelId} role="tabpanel" hidden={bodyHidden || currentTab !== "queued"}>
        <ComposerTopTrayContext value={embeddedTrayContext}>{queuedPrompts}</ComposerTopTrayContext>
      </div>
    </div>
  );
});

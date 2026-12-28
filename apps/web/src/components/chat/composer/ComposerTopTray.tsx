import type { OrchestrationV2PlanStep } from "@von/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon, ListEndIcon, ListTodoIcon } from "lucide-react";
import {
  memo,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { OC_SPRINGS, OcSpring, prefersReducedMotion } from "../opencode/spring";
import { ComposerBanner } from "./ComposerBanner";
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

/** Smoothly morphs the docked tray body height from the bottom edge using a critically damped spring. */
function TrayHeightFrame({ open, children }: { open: boolean; children: ReactNode }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const springRef = useRef<OcSpring | null>(null);
  const rafRef = useRef<number | null>(null);
  const hasMeasuredRef = useRef(false);
  const lastHeightRef = useRef(0);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- animates live DOM height across tab switches, list updates, and collapse with ResizeObserver + analytic spring
  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const cancel = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const readGoal = () => (open ? inner.getBoundingClientRect().height : 0);

    const animateTo = (goal: number) => {
      if (prefersReducedMotion()) {
        cancel();
        springRef.current = null;
        lastHeightRef.current = goal;
        outer.style.height = open ? "auto" : "0px";
        return;
      }

      const current = springRef.current?.value ?? lastHeightRef.current;
      if (Math.abs(current - goal) < 0.5 && rafRef.current === null) {
        lastHeightRef.current = goal;
        outer.style.height = open ? "auto" : "0px";
        return;
      }

      const spring = springRef.current ?? new OcSpring(current, OC_SPRINGS.TOAST_OUT);
      spring.value = current;
      spring.set(goal);
      springRef.current = spring;
      outer.style.height = `${Math.max(0, current)}px`;

      if (rafRef.current !== null) return;

      let last = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        const nextGoal = readGoal();
        spring.set(nextGoal);
        const value = spring.step(dt);
        lastHeightRef.current = Math.max(0, value);
        outer.style.height = `${lastHeightRef.current}px`;

        if (spring.settled || Math.abs(value - nextGoal) < 0.5) {
          rafRef.current = null;
          springRef.current = null;
          lastHeightRef.current = nextGoal;
          outer.style.height = open ? "auto" : "0px";
          return;
        }
        rafRef.current = requestAnimationFrame(step);
      };

      rafRef.current = requestAnimationFrame(step);
    };

    if (!hasMeasuredRef.current) {
      hasMeasuredRef.current = true;
      lastHeightRef.current = readGoal();
      outer.style.height = open ? "auto" : "0px";
    } else {
      animateTo(readGoal());
    }

    const stopObserving = observeResize(
      inner,
      () => {
        if (!open) return;
        const goal = inner.getBoundingClientRect().height;
        if (springRef.current && Math.abs(springRef.current.target - goal) < 0.5) return;
        if (!springRef.current && Math.abs(lastHeightRef.current - goal) < 0.5) return;
        animateTo(goal);
      },
      { flush: false },
    );

    return () => {
      stopObserving();
      cancel();
    };
  }, [open]);

  return (
    <div
      ref={outerRef}
      inert={open ? undefined : true}
      className="overflow-hidden will-change-[height]"
    >
      <div ref={innerRef} className="min-h-0">
        {children}
      </div>
    </div>
  );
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
      "inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2 font-medium text-xs/4 outline-none transition-colors duration-150 ease-out focus-visible:bg-foreground/10 motion-reduce:transition-none",
      selected
        ? "bg-foreground/8 text-foreground"
        : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
    );

  return (
    <ComposerBanner.Attachment data-composer-top-tray="true">
      <ComposerBanner.Root className="flex min-h-0 flex-col after:shrink-0">
        <div className="flex min-h-6 items-center justify-between gap-2 px-1">
          <div
            role="tablist"
            aria-label={gt("Composer items")}
            className="flex min-w-0 items-center gap-1"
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
              <ListTodoIcon className="size-3 shrink-0" aria-hidden />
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
              <ListEndIcon className="size-3 shrink-0" aria-hidden />
              <span>{gt("Queued", { $context: "noun, queued prompt stack header" })}</span>
              {queuedCount !== null ? (
                <span className="font-normal text-muted-foreground tabular-nums">
                  {queuedCount}
                </span>
              ) : null}
            </button>
          </div>
          <button
            type="button"
            aria-label={collapsed ? gt("Expand panel") : gt("Collapse panel")}
            aria-expanded={!bodyHidden}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-150 ease-out hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:text-foreground motion-reduce:transition-none"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => setCollapsed((value) => !value)}
          >
            <ChevronDownIcon
              className={cn(
                "size-3.5 transition-transform duration-150 ease-out motion-reduce:transition-none",
                bodyHidden && "-rotate-180",
              )}
            />
          </button>
        </div>
        <TrayHeightFrame open={!bodyHidden}>
          <div
            id={tasksPanelId}
            role="tabpanel"
            hidden={currentTab !== "tasks"}
            className={cn(!bodyHidden && currentTab === "tasks" && "animate-von-tab-fade")}
          >
            <ComposerTasksMenu
              embedded
              steps={activeTodoList.steps}
              {...(activeTodoList.explanation ? { explanation: activeTodoList.explanation } : {})}
              minimized={false}
              onToggleMinimized={onToggleTasksMinimized}
            />
          </div>
          <div
            id={queuedPanelId}
            role="tabpanel"
            hidden={currentTab !== "queued"}
            className={cn(!bodyHidden && currentTab === "queued" && "animate-von-tab-fade")}
          >
            <ComposerTopTrayContext value={embeddedTrayContext}>
              {queuedPrompts}
            </ComposerTopTrayContext>
          </div>
        </TrayHeightFrame>
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
});

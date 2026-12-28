import { TimelinePendingApprovalRow } from "./TimelinePendingApprovalRow";
import { WorkLogList, WorkLogRow } from "./WorkLog";
import type { WorktreeSetupSnapshot } from "@von/contracts";
import { type ToolActivityIcon } from "@von/contracts";
import {
  resolveViewedImageAsset,
  resolveWorkEntryToolIcon,
  workEntriesViewedImagePaths,
} from "@von/client-runtime/work-log/presentation";
import { resolveWorkGroupScrollAnchor } from "@von/client-runtime/work-log/scroll-anchor";
import { useAssetUrls } from "~/assets/assetUrls";
import { toServerClock } from "@von/client-runtime/clock";
import { observeResize } from "~/lib/observeResize";
import { useStableCallback } from "~/hooks/useStableCallback";
import { observeVisibleAnimation } from "../../../lib/visibleAnimation";
import { T, useGT, useMessages } from "gt-react";
import { memo, use, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { workEntryDisplayIndicatesToolFailure } from "../../../utils/session-logic";
import { assetMediaActionsSource } from "../markdown/ChatMarkdownMedia";
import { Minimize2Icon, XIcon } from "lucide-react";
import { Button } from "../../ui/button";
import { getVirtualizedScrollFadeClassName } from "../../ui/scroll-area";
import {
  liveWorkEntryLabel,
  resolveWorkGroupScrollIndex,
  shouldFollowWorkGroupAppend,
  workEntryIsVisibleInGroup,
  type MessagesTimelineRow,
} from "./MessagesTimeline.logic";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";
import { Spinner } from "../../ui/spinner";
import { WorktreeSetupCard } from "../cards/WorktreeSetupCard";
import { cn } from "~/lib/utils";
import { type TimestampFormat } from "@von/contracts/settings";
import {
  TimelineRowCtx,
  TimelineRowActivityCtx,
  WorkGroupViewCtx,
  type WorkGroupViewedImage,
  type TimelineWorkEntry,
  type TimelineRow,
} from "./timelineRowContext";
import { ProviderStartingIcon } from "../model-picker/ProviderStartingIcon";
import { TimelineRowTimestamp } from "./TimelineRowParts";
import { useConversationCapabilities } from "~/chat-side/conversation/ConversationCapabilities";
import {
  OcChatLogoMark,
  OcChatPixelWord,
  OcFold,
  OcIconTile,
  OcNestedRail,
  OcOdometer,
  OcShimmer,
  OcTriangle,
  OC_TIMING,
  prefersReducedMotion,
} from "../opencode";
import { attachSmoothStreamScroll, type SmoothStreamScrollController } from "./smoothStreamScroll";
import {
  failedToolIconClassName,
  toolIconAcceptsTint,
  type WorkEntryIconName,
  ToolActivityIconView,
} from "./TimelineToolActivityIcon";
import {
  useThreadReadTarget,
  threadReadLabel,
  ThreadReadLabel,
  ReasoningTraceContent,
  SimpleWorkEntryRow,
} from "./TimelineWorkEntryRow";
import { toolGroupSummaryIconName, workEntryIconName } from "./TimelineWorkEntryRow.logic";
import { formatWorkingTimerNow } from "./TimelineWorkGroupRows.logic";

export const WorkGroupSection = memo(function WorkGroupSection({
  anchorKey,
  disclosureAnchorKey = anchorKey,
  groupedEntries,
  isExpandedToolGroup,
  live = false,
  displayLabel,
}: {
  anchorKey: string;
  disclosureAnchorKey?: string;
  groupedEntries: Extract<MessagesTimelineRow, { kind: "work" }>["groupedEntries"];
  isExpandedToolGroup: boolean;
  live?: boolean;
  displayLabel?: string | undefined;
}) {
  const {
    workspaceRoot,
    routeThreadKey,
    onToggleWorkEntry,
    onWorkEntryContentReady,
    pendingApprovals,
  } = use(TimelineRowCtx);
  const gt = useGT();
  const isNotebook = useConversationCapabilities().kind === "notebook";
  const nonEmptyEntries = groupedEntries.filter((entry) => {
    if (isNotebook && entry.itemType === "reasoning") return false;
    const item = entry.projectedItem?.item;
    return (
      (item?.type === "approval_request" && pendingApprovals.has(item.requestId)) ||
      workEntryIsVisibleInGroup(entry, isExpandedToolGroup)
    );
  });

  if (nonEmptyEntries.length === 0) return null;
  if (isExpandedToolGroup && nonEmptyEntries.every((entry) => entry.itemType === "reasoning")) {
    return <ReasoningTraceContent entries={nonEmptyEntries} />;
  }
  if (isExpandedToolGroup) {
    return (
      <ExpandedWorkGroupEntries
        key={`${routeThreadKey}:${anchorKey}`}
        anchorKey={anchorKey}
        disclosureAnchorKey={disclosureAnchorKey}
        entries={nonEmptyEntries}
        groupedEntries={groupedEntries}
        live={live}
        workspaceRoot={workspaceRoot}
      />
    );
  }

  return (
    <section aria-label={gt("Activity")}>
      {nonEmptyEntries.map((workEntry) => (
        <SimpleWorkEntryRow
          key={workEntry.id}
          workEntry={workEntry}
          workspaceRoot={workspaceRoot}
          displayLabel={displayLabel}
          onToggleEntry={(collapsed) =>
            onToggleWorkEntry(disclosureAnchorKey, collapsed, workEntry.id)
          }
          onContentReady={() => onWorkEntryContentReady?.(disclosureAnchorKey, workEntry.id)}
        />
      ))}
    </section>
  );
});

function WorkingTimer({ createdAt }: { createdAt: string }) {
  const { activeThreadEnvironmentId } = use(TimelineRowCtx);
  const [label, setLabel] = useState(() =>
    formatWorkingTimerNow(createdAt, activeThreadEnvironmentId),
  );

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- advances the elapsed timer on exact 1s boundaries
  useEffect(() => {
    const startedAtMs = Date.parse(createdAt);
    const update = () => {
      setLabel(formatWorkingTimerNow(createdAt, activeThreadEnvironmentId));
    };
    update();
    if (!Number.isFinite(startedAtMs)) return;

    let timer: number | null = null;
    const schedule = () => {
      const elapsedMs = Math.max(
        0,
        toServerClock(activeThreadEnvironmentId, Date.now()) - startedAtMs,
      );
      const delayMs = Math.max(100, 1000 - (elapsedMs % 1000));
      timer = window.setTimeout(() => {
        update();
        schedule();
      }, delayMs);
    };
    schedule();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [createdAt, activeThreadEnvironmentId]);

  return (
    <OcOdometer slotKey={`working-timer:${createdAt}`} value={label} className="oc-working-timer" />
  );
}

const compactWorkEntryHeight = 24;

// The thumbnail strip below the group is its own virtualized row, so the gallery an expanded
// entry opens is built from the same entries rather than from the strip's mounted images.
function useWorkGroupViewedImages(
  groupedEntries: ReadonlyArray<TimelineWorkEntry>,
): ReadonlyArray<WorkGroupViewedImage> {
  const { threadRef, workspaceRoot, activeThreadEnvironmentId } = use(TimelineRowCtx);
  const gt = useGT();
  const fallbackName = gt("image", { $context: "fallback name of an image without alt text" });
  const viewed = threadRef
    ? workEntriesViewedImagePaths(groupedEntries).flatMap((path) => {
        const asset = resolveViewedImageAsset(path, {
          threadId: threadRef.threadId,
          workspaceRoot,
        });
        return asset ? [{ path, asset }] : [];
      })
    : [];
  const environmentId = threadRef?.environmentId ?? activeThreadEnvironmentId;
  const urls = useAssetUrls(
    environmentId,
    viewed.map(({ asset }) => asset.resource),
  );
  return viewed.map(({ path, asset }, index) => {
    const url = urls[index];
    if (!url) return { path, item: null };
    const src = url + asset.srcFragment;
    const name = asset.alt.trim() || fallbackName;
    return {
      path,
      item: {
        src,
        name,
        actionsSource: assetMediaActionsSource({
          environmentId,
          resource: asset.resource,
          kind: "image",
          name: asset.alt || fallbackName,
          src,
          workspaceRoot,
        }),
      },
    };
  });
}

const LIVE_WORK_GROUP_EDGE_PX = 32;
const NESTED_VIRTUALIZE_THRESHOLD = 40;

function ExpandedWorkGroupEntries({
  anchorKey,
  disclosureAnchorKey,
  entries,
  groupedEntries,
  live,
  workspaceRoot,
}: {
  anchorKey: string;
  disclosureAnchorKey: string;
  entries: TimelineWorkEntry[];
  groupedEntries: ReadonlyArray<TimelineWorkEntry>;
  live: boolean;
  workspaceRoot: string | undefined;
}) {
  const {
    workGroupViewState: viewState,
    closingWorkGroupIds,
    onToggleWorkEntry,
    onWorkEntryContentReady,
  } = use(TimelineRowCtx);
  const groupId = anchorKey.endsWith(":details")
    ? anchorKey.slice(0, -":details".length)
    : anchorKey;
  const isClosing = closingWorkGroupIds?.has(groupId) === true;
  const viewedImages = useWorkGroupViewedImages(groupedEntries);
  const groupView = {
    state: viewState,
    viewedImages,
    live,
    onToggleEntry: (collapsed: boolean, entryId: string) =>
      onToggleWorkEntry(disclosureAnchorKey, collapsed, entryId),
    onContentReady: (entryId: string) => onWorkEntryContentReady?.(disclosureAnchorKey, entryId),
  };
  return (
    <WorkGroupViewCtx value={groupView}>
      <OcFold open={!isClosing}>
        <OcNestedRail
          topGap={6}
          onCollapse={() => onToggleWorkEntry(disclosureAnchorKey, true, groupId)}
        >
          <WorkLogList>
            {entries.length <= NESTED_VIRTUALIZE_THRESHOLD ? (
              <PlainWorkGroupEntries
                anchorKey={anchorKey}
                entries={entries}
                live={live}
                workspaceRoot={workspaceRoot}
              />
            ) : (
              <VirtualizedWorkGroupEntries
                anchorKey={anchorKey}
                entries={entries}
                live={live}
                workspaceRoot={workspaceRoot}
              />
            )}
          </WorkLogList>
        </OcNestedRail>
      </OcFold>
    </WorkGroupViewCtx>
  );
}

function PlainWorkGroupEntries({
  anchorKey,
  entries,
  live,
  workspaceRoot,
}: {
  anchorKey: string;
  entries: TimelineWorkEntry[];
  live: boolean;
  workspaceRoot: string | undefined;
}) {
  const { workGroupViewState: viewState } = use(TimelineRowCtx);
  const gt = useGT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const smoothScrollRef = useRef<SmoothStreamScrollController | null>(null);
  const atLiveEdgeRef = useRef(true);
  const liveRef = useRef(live);
  const prevLiveLenRef = useRef(entries.length);
  const saveTimerRef = useRef<number | null>(null);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- keeps latest live flag synced for the imperative spring scroll controller
  useLayoutEffect(() => {
    liveRef.current = live;
    if (!live) smoothScrollRef.current?.cancel();
  }, [live]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- attaches smooth spring scroll gliding and ResizeObserver pinning to the live tool-call list
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const controller = attachSmoothStreamScroll(
      element,
      () => liveRef.current && atLiveEdgeRef.current && !prefersReducedMotion(),
    );
    smoothScrollRef.current = controller;
    const sync = () => {
      if (!liveRef.current || !atLiveEdgeRef.current) return;
      const target = Math.max(0, element.scrollHeight - element.clientHeight);
      if (Math.abs(target - element.scrollTop) <= 0.5) return;
      if (prefersReducedMotion()) {
        element.scrollTop = target;
      } else {
        controller.wake();
      }
    };
    if (liveRef.current) {
      element.scrollTop = element.scrollHeight;
      atLiveEdgeRef.current = true;
    }
    const content = element.firstElementChild;
    const stopResize = observeResize(content ? [element, content] : element, sync, {
      flush: false,
    });
    return () => {
      stopResize();
      controller.dispose();
      if (smoothScrollRef.current === controller) smoothScrollRef.current = null;
    };
  }, []);

  const savePosition = () => {
    const element = scrollRef.current;
    if (!element) return;
    const rows = Array.from(element.querySelectorAll<HTMLElement>("[data-work-entry-id]"));
    if (rows.length === 0) return;
    const viewportTop = element.getBoundingClientRect().top;
    let anchorRow: HTMLElement | undefined;
    let anchorTop = viewportTop;
    for (const row of rows) {
      const top = row.getBoundingClientRect().top;
      if (top <= viewportTop + 1) {
        anchorRow = row;
        anchorTop = top;
      } else {
        break;
      }
    }
    anchorRow ??= rows[0];
    if (!anchorRow) return;
    const entryId = anchorRow.dataset.workEntryId;
    if (!entryId) return;
    anchorTop = anchorRow.getBoundingClientRect().top;
    viewState.scrollPositions.set(anchorKey, {
      entryId,
      offset: Math.max(0, viewportTop - anchorTop),
    });
  };

  // Restore a remembered intra-group scroll anchor once on mount for settled groups.
  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- restores the DOM scroll offset of a settled group on mount
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element || live) return;
    const anchor = viewState.scrollPositions.get(anchorKey);
    if (!anchor) return;
    const row = Array.from(element.querySelectorAll<HTMLElement>("[data-work-entry-id]")).find(
      (candidate) => candidate.dataset.workEntryId === anchor.entryId,
    );
    if (!row) return;
    const rowTop =
      row.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop;
    element.scrollTop = Math.max(0, rowTop - anchor.offset);
  }, [anchorKey, live, viewState.scrollPositions]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- smoothly glides a live group to the bottom as new entries append
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (!live) {
      prevLiveLenRef.current = entries.length;
      return;
    }
    const grew = entries.length > prevLiveLenRef.current;
    prevLiveLenRef.current = entries.length;
    if (grew) {
      atLiveEdgeRef.current = true;
      if (prefersReducedMotion()) {
        element.scrollTop = element.scrollHeight;
      } else {
        smoothScrollRef.current?.wake();
      }
      return;
    }
    if (atLiveEdgeRef.current) element.scrollTop = element.scrollHeight;
  }, [live, entries.length]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- clears a pending scroll-position save timer on unmount
  useEffect(
    () => () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    },
    [],
  );

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    atLiveEdgeRef.current =
      element.scrollHeight - element.clientHeight - element.scrollTop <= LIVE_WORK_GROUP_EDGE_PX;
    if (saveTimerRef.current !== null) return;
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      savePosition();
    }, 100);
  };

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={gt("Tool calls")}
      tabIndex={0}
      data-tool-group-scroll=""
      onScroll={handleScroll}
      onWheel={(event) => {
        if (event.deltaY < 0) smoothScrollRef.current?.cancel();
      }}
      onTouchMove={() => smoothScrollRef.current?.cancel()}
      className="oc-work-scroll max-h-[min(18rem,50dvh)] scroll-py-6 overflow-x-hidden overflow-y-auto overscroll-y-none rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
    >
      {entries.map((entry) => (
        <SimpleWorkEntryRow key={entry.id} workEntry={entry} workspaceRoot={workspaceRoot} />
      ))}
    </div>
  );
}

function VirtualizedWorkGroupEntries({
  anchorKey,
  entries,
  live,
  workspaceRoot,
}: {
  anchorKey: string;
  entries: TimelineWorkEntry[];
  live: boolean;
  workspaceRoot: string | undefined;
}) {
  const { workGroupViewState: viewState } = use(TimelineRowCtx);
  const gt = useGT();
  const [initialScrollIndex] = useState(() =>
    live && entries.length > 0
      ? { index: entries.length - 1, viewPosition: 1 }
      : resolveWorkGroupScrollIndex(entries, viewState.scrollPositions.get(anchorKey)),
  );
  const [restoringPosition, setRestoringPosition] = useState(
    !live && initialScrollIndex !== undefined,
  );
  const listRef = useRef<LegendListRef>(null);
  const smoothScrollRef = useRef<SmoothStreamScrollController | null>(null);
  const atLiveEdgeRef = useRef(true);
  const liveRef = useRef(live);
  const prevLiveLenRef = useRef(entries.length);
  const [expandedContentHeight, setExpandedContentHeight] = useState(0);
  const [fades, setFades] = useState({ top: false, bottom: false, viewportHeight: 0 });
  const [appendState, setAppendState] = useState({ entries, follow: live });
  // Capture the pre-change edge once per incoming array, before new layout
  // metrics arrive. Edge/viewport changes never turn a status update into a follow.
  if (appendState.entries !== entries) {
    setAppendState({
      entries,
      follow:
        live ||
        (fades.viewportHeight > 0 &&
          shouldFollowWorkGroupAppend(appendState.entries, entries, fades.bottom ? Infinity : 0)),
    });
  }

  const updateScrollFades = useStableCallback(() => {
    const element = listRef.current?.getScrollableNode();
    if (!element) return;
    const distanceFromEnd = element.scrollHeight - element.clientHeight - element.scrollTop;
    const viewportHeight = element.clientHeight;
    const top = element.scrollTop > 1;
    const bottom = distanceFromEnd > 1;
    setFades((previous) =>
      previous.top === top &&
      previous.bottom === bottom &&
      previous.viewportHeight === viewportHeight
        ? previous
        : { top, bottom, viewportHeight },
    );
  });

  const handleScroll = () => {
    const element = listRef.current?.getScrollableNode();
    if (element && live) {
      atLiveEdgeRef.current =
        element.scrollHeight - element.clientHeight - element.scrollTop <= LIVE_WORK_GROUP_EDGE_PX;
    }
    const state = listRef.current?.getState();
    const position = state && resolveWorkGroupScrollAnchor(state);
    if (position) {
      viewState.scrollPositions.set(anchorKey, {
        entryId: position.rowId,
        offset: position.offsetWithinRow,
      });
    }
    updateScrollFades();
  };

  const handleLoad = () => {
    const list = listRef.current;
    const element = list?.getScrollableNode();
    if (live && element) {
      element.scrollTop = element.scrollHeight;
      atLiveEdgeRef.current = true;
    } else if (initialScrollIndex && list && element) {
      // Bootstrap can report the restored target before the DOM has applied it.
      // Reconcile once at load, before releasing the measured anchor row.
      const offset = Math.max(
        0,
        Math.min(list.getState().scroll, element.scrollHeight - element.clientHeight),
      );
      if (Math.abs(element.scrollTop - offset) > 1) {
        void list.scrollToOffset({ offset, animated: false });
      }
    }
    setRestoringPosition(false);
  };

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- re-arms live bottom gliding when new tool calls append to an active group
  useLayoutEffect(() => {
    liveRef.current = live;
    const grew = entries.length > prevLiveLenRef.current;
    prevLiveLenRef.current = entries.length;
    if (!live) {
      smoothScrollRef.current?.cancel();
      return;
    }
    if (grew) {
      atLiveEdgeRef.current = true;
      smoothScrollRef.current?.wake();
    }
  }, [live, entries.length]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- observes the list scroller and its content with ResizeObserver to update scroll fades and smoothly glide live output to the bottom
  useLayoutEffect(() => {
    const element = listRef.current?.getScrollableNode();
    if (!element) return;
    const controller = attachSmoothStreamScroll(
      element,
      () => liveRef.current && atLiveEdgeRef.current && !prefersReducedMotion(),
    );
    smoothScrollRef.current = controller;
    const cancelOnWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) controller.cancel();
    };
    const cancelOnTouch = () => controller.cancel();
    element.addEventListener("wheel", cancelOnWheel, { passive: true });
    element.addEventListener("touchmove", cancelOnTouch, { passive: true });
    const sync = () => {
      if (liveRef.current && atLiveEdgeRef.current) {
        const target = Math.max(0, element.scrollHeight - element.clientHeight);
        if (Math.abs(target - element.scrollTop) > 0.5) {
          if (prefersReducedMotion()) {
            element.scrollTop = target;
          } else {
            controller.wake();
          }
        }
      }
      updateScrollFades();
    };
    sync();
    const content = element.firstElementChild;
    const stopResize = observeResize(content ? [element, content] : element, sync, {
      flush: false,
    });
    return () => {
      stopResize();
      element.removeEventListener("wheel", cancelOnWheel);
      element.removeEventListener("touchmove", cancelOnTouch);
      controller.dispose();
      if (smoothScrollRef.current === controller) smoothScrollRef.current = null;
    };
  }, [updateScrollFades]);

  const renderEntry = ({ item }: { item: TimelineWorkEntry }) => (
    <SimpleWorkEntryRow key={item.id} workEntry={item} workspaceRoot={workspaceRoot} />
  );

  const updateExpandedContentHeight = () => {
    const state = listRef.current?.getState();
    let height = 0;
    for (const entryId of viewState.expandedEntries) {
      if (state?.indexByKey(entryId) === undefined) continue;
      height += Math.max(
        0,
        (state.sizes.get(entryId) ?? compactWorkEntryHeight) - compactWorkEntryHeight,
      );
    }
    setExpandedContentHeight((prev) => (prev === height ? prev : height));
  };

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- reads expanded row sizes from LegendList's measured state after paint without synchronous cascading renders
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(updateExpandedContentHeight);
    return () => cancelAnimationFrame(raf);
  }, [updateExpandedContentHeight]);

  return (
    <LegendList
      ref={listRef}
      data={entries}
      extraData={workspaceRoot}
      keyExtractor={workEntryKey}
      renderItem={renderEntry}
      estimatedItemSize={compactWorkEntryHeight}
      drawDistance={240}
      recycleItems
      {...(initialScrollIndex ? { initialScrollIndex } : {})}
      maintainScrollAtEnd={
        live ? false : appendState.follow ? { animated: false, on: { dataChange: true } } : false
      }
      maintainScrollAtEndThreshold={1 / Math.max(1, fades.viewportHeight)}
      // Measure the restored row even when an intra-row offset puts its
      // estimated bounds outside the list's small bootstrap render window.
      {...(restoringPosition && initialScrollIndex
        ? { alwaysRender: { indices: [initialScrollIndex.index] } }
        : {})}
      maintainVisibleContentPosition
      onLoad={handleLoad}
      onScroll={handleScroll}
      onLayout={updateScrollFades}
      onItemSizeChanged={updateExpandedContentHeight}
      tabIndex={0}
      role="region"
      aria-label={gt("Tool calls")}
      data-tool-group-scroll=""
      style={{ maxHeight: `calc(min(18rem, 50dvh) + ${expandedContentHeight}px)` }}
      className={cn(
        "oc-work-scroll scroll-py-6 overflow-x-hidden overscroll-y-none rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
        (fades.top || fades.bottom) && "scrollbar-gutter-stable",
        getVirtualizedScrollFadeClassName(fades),
      )}
    />
  );
}

const workEntryKey = (entry: TimelineWorkEntry) => entry.id;

export function WorkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "working" }> }) {
  const gt = useGT();
  const isNotebook = useConversationCapabilities().kind === "notebook";
  const { isCompacting, isPreparingWorktree, backgroundWorktreeSetup } =
    use(TimelineRowActivityCtx);
  const compacting = row.compacting === true || isCompacting;
  if (isNotebook && !compacting && !isPreparingWorktree) return null;
  const mode = isPreparingWorktree ? "worktree" : compacting ? "compacting" : "working";
  const workingWord = gt("Working");
  const shimmerText =
    mode === "worktree"
      ? gt("Setting up worktree…")
      : mode === "compacting"
        ? gt("Compacting…")
        : workingWord;
  const label = isPreparingWorktree ? (
    <OcShimmer
      text={shimmerText}
      speedPxS={OC_TIMING.SHIMMER_SPEED_PX_S}
      className="oc-shimmer-lead"
    />
  ) : compacting ? (
    <CompactingLabel createdAt={row.createdAt} />
  ) : row.createdAt ? (
    <span className="inline-flex h-4 items-center gap-1.5 leading-4">
      <OcShimmer
        text={workingWord}
        speedPxS={OC_TIMING.SHIMMER_SPEED_PX_S}
        className="oc-shimmer-lead"
      />
      <WorkingTimer createdAt={row.createdAt} />
    </span>
  ) : (
    <OcShimmer
      text={workingWord}
      speedPxS={OC_TIMING.SHIMMER_SPEED_PX_S}
      className="oc-shimmer-lead"
    />
  );
  return (
    <div
      className="oc-working-lane oc-handoff-working oc-text-muted flex min-w-0 items-center gap-2 px-0 tabular-nums"
      data-visible="true"
    >
      <span className="inline-flex min-w-0 shrink-0 items-center whitespace-nowrap">{label}</span>
      {backgroundWorktreeSetup ? (
        <BackgroundWorktreeSetupChip snapshot={backgroundWorktreeSetup} />
      ) : null}
    </div>
  );
}

function BackgroundWorktreeSetupChip({ snapshot }: { snapshot: WorktreeSetupSnapshot }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const terminalId = snapshot.setupScript?.terminalId ?? null;
  const openTerminal = ctx.onOpenWorktreeSetupTerminal;
  const onOpenTerminal = openTerminal && terminalId ? () => openTerminal(terminalId) : null;
  const scriptName = snapshot.setupScript?.name ?? gt("Setup script");
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost-muted"
            size="micro"
            className="ml-auto min-w-0 shrink-0"
            aria-label={gt(
              "Background setup is still running: {scriptName}. Show setup progress.",
              { scriptName },
            )}
          />
        }
      >
        <Spinner className="size-3 shrink-0" />
        <span className="truncate">
          <T>Background setup</T>
        </span>
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" width="lg" padding="compact">
        <WorktreeSetupCard
          snapshot={snapshot}
          embedded
          onCancel={null}
          onWorkLocally={null}
          onOpenTerminal={onOpenTerminal}
        />
      </PopoverPopup>
    </Popover>
  );
}

function CompactingLabel({ createdAt }: { createdAt: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Minimize2Icon aria-hidden="true" className="size-3" />
      {createdAt ? (
        <span>
          <T>
            Compacting for <WorkingTimer createdAt={createdAt} />
          </T>
        </span>
      ) : (
        <T>Compacting…</T>
      )}
    </span>
  );
}

export function ThinkingTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "thinking" }> }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const isNotebook = useConversationCapabilities().kind === "notebook";
  const { isCompacting, isPreparingWorktree, providerStartingLabel, providerStarting } =
    use(TimelineRowActivityCtx);
  if (isPreparingWorktree || isCompacting) return <WorkLogRow label="" />;
  // A failed group keeps this disclosure while an approval waits, but nothing is thinking then.
  const live = ctx.pendingApprovals.size === 0;
  const startingLabel = providerStartingLabel === null ? null : m(providerStartingLabel);
  const label = isNotebook
    ? (row.label ??
      startingLabel ??
      (live ? gt("Drafting your response") : gt("Reviewed your request")))
    : (startingLabel ?? (live ? gt("Thinking") : gt("Thought")));
  const stableChatSeed = row.id;
  const content = (
    <span className="inline-flex min-w-0 items-center gap-2">
      {isNotebook ? (
        live ? (
          <OcChatLogoMark active reloadKey={stableChatSeed} />
        ) : null
      ) : (
        <OcIconTile state={live ? "running" : "idle"} active={live}>
          {providerStarting !== null ? (
            <ProviderStartingIcon
              environmentId={ctx.activeThreadEnvironmentId ?? null}
              instanceId={providerStarting.instanceId}
              driver={providerStarting.driver}
            />
          ) : (
            <ToolActivityIconView
              icon={undefined}
              fallbackName="brain"
              className="size-3.5 shrink-0"
              muted={!live}
            />
          )}
        </OcIconTile>
      )}
      {isNotebook && live ? (
        <span className="inline-flex h-7 min-w-0 max-w-full items-center">
          <OcChatPixelWord seed={stableChatSeed} active />
        </span>
      ) : (
        <span
          key={`${live ? "live" : "done"}:${label}`}
          className="oc-status-swap inline-flex h-7 min-w-0 max-w-full items-center"
        >
          {live ? (
            <OcShimmer text={label} speedPxS={OC_TIMING.SHIMMER_SPEED_PX_S} />
          ) : (
            <span className="oc-truncate-fade oc-text-muted">{label}</span>
          )}
        </span>
      )}
    </span>
  );
  const { groupId } = row;
  if (groupId === undefined) {
    return <div className="oc-trigger oc-trigger-static">{content}</div>;
  }
  return (
    <button
      type="button"
      className="oc-trigger oc-row-group group/live-work gap-1.5"
      aria-expanded={row.expanded === true}
      onClick={() => ctx.onToggleWorkGroup(groupId, row.id, row.expanded === true)}
    >
      {content}
      <OcTriangle open={row.expanded === true} className="ms-0.5" />
    </button>
  );
}

function LiveActivityRow({
  label,
  iconName,
  iconNode,
  toolIcon,
  failed = false,
  active = false,
  shimmer = false,
  notebookMode = false,
  reloadKey,
}: {
  label: ReactNode;
  iconName?: WorkEntryIconName;
  /** Replaces the named icon. */
  iconNode?: ReactNode;
  toolIcon?: ToolActivityIcon | undefined;
  failed?: boolean;
  active?: boolean;
  shimmer?: boolean;
  notebookMode?: boolean;
  reloadKey?: string | undefined;
}) {
  const animated = active && !failed;
  const tileState = failed ? "failed" : animated ? "running" : "idle";
  const labelText = typeof label === "string" ? label : null;
  const showShimmer = animated && shimmer && labelText !== null;
  const notebookReloadKey = reloadKey ?? "chat-active";
  return (
    <div
      ref={animated ? observeVisibleAnimation : undefined}
      className="oc-ui-text relative flex h-7 min-h-7 w-fit max-w-full min-w-0 items-center gap-2"
    >
      {notebookMode ? (
        animated ? (
          <OcChatLogoMark active reloadKey={notebookReloadKey} />
        ) : null
      ) : iconName ? (
        <OcIconTile state={tileState} active={animated}>
          {iconNode ? (
            iconNode
          ) : (
            <span key={iconName} className="oc-inline-suffix-in inline-flex">
              <ToolActivityIconView
                icon={toolIcon}
                fallbackName={iconName}
                className="size-3.5 shrink-0"
                muted={!animated && !failed}
              />
            </span>
          )}
        </OcIconTile>
      ) : null}
      {notebookMode && animated ? (
        <span className="inline-flex h-7 max-w-full min-w-0 items-center">
          <OcChatPixelWord seed={notebookReloadKey} active />
        </span>
      ) : (
        <span className="oc-truncate-fade oc-text-muted min-w-0">
          {labelText !== null ? (
            showShimmer ? (
              <span
                key={labelText}
                className="oc-status-swap inline-flex h-7 max-w-full min-w-0 items-center"
              >
                <OcShimmer text={labelText} speedPxS={OC_TIMING.SHIMMER_SPEED_PX_S} />
              </span>
            ) : (
              <span
                key={labelText}
                className="oc-status-swap oc-truncate-fade inline-flex h-7 max-w-full min-w-0 items-center truncate"
              >
                {labelText}
              </span>
            )
          ) : (
            label
          )}
        </span>
      )}
      {failed && !notebookMode && iconName !== undefined && !toolIconAcceptsTint(toolIcon) ? (
        <XIcon aria-hidden className={cn("size-3 shrink-0", failedToolIconClassName)} />
      ) : null}
    </div>
  );
}

export function LiveWorkEntryTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "work-live" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const isNotebook = useConversationCapabilities().kind === "notebook";
  const threadTarget = useThreadReadTarget(row.entry, ctx.activeThreadEnvironmentId);
  const notebookLabel = isNotebook
    ? (row.displayLabel ??
      (row.active ? gt("Drafting your response") : gt("Reviewed your request")))
    : null;
  const label = notebookLabel ?? liveWorkEntryLabel(row.entry, ctx.workspaceRoot, row.active, m);
  const threadLabel =
    notebookLabel === null ? threadReadLabel(label, row.entry, threadTarget, m) : null;

  const item = row.entry.projectedItem?.item;
  const pendingApproval =
    item?.type === "approval_request" ? ctx.pendingApprovals.get(item.requestId) : undefined;
  const isExpanded = row.expanded && ctx.closingWorkGroupIds?.has(row.groupId) !== true;
  if (pendingApproval) return <TimelinePendingApprovalRow approval={pendingApproval} />;

  const failed = workEntryDisplayIndicatesToolFailure(row.entry);
  return (
    <button
      type="button"
      className={cn(
        "oc-trigger oc-row-group group/live-work min-h-7 items-center justify-start gap-1.5 text-left",
        row.active && "oc-work-entry-enter",
      )}
      aria-label={
        failed
          ? gt("{label}, tool call failed", {
              label: threadLabel?.text ?? label,
            })
          : undefined
      }
      aria-expanded={isExpanded}
      onClick={() => ctx.onToggleWorkGroup(row.groupId, row.id, isExpanded)}
    >
      <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
        <LiveActivityRow
          label={
            threadLabel ? (
              <ThreadReadLabel
                label={threadLabel}
                environmentId={ctx.activeThreadEnvironmentId}
                linked={false}
              />
            ) : (
              label
            )
          }
          iconName={workEntryIconName(row.entry)}
          toolIcon={resolveWorkEntryToolIcon(row.entry)}
          failed={failed}
          active={row.active}
          shimmer={row.active && (isNotebook || row.entry.itemType === "reasoning")}
          notebookMode={isNotebook}
          reloadKey={isNotebook ? row.id : undefined}
        />
        <OcTriangle open={isExpanded} className="ms-0.5" />
      </span>
    </button>
  );
}

export function WorkGroupToggleTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "work-toggle" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const isExpanded = row.expanded && ctx.closingWorkGroupIds?.has(row.groupId) !== true;
  return (
    <WorkGroupHeader
      label={row.summary}
      iconName={row.toolSurface ?? toolGroupSummaryIconName(row.summaryKind)}
      toolIcon={row.toolIcon}
      failed={row.hasFailure}
      expanded={isExpanded}
      createdAt={row.createdAt}
      timestampFormat={ctx.timestampFormat}
      onToggle={() => ctx.onToggleWorkGroup(row.groupId, row.id, row.expanded)}
    />
  );
}

function WorkGroupHeader(props: {
  label: string;
  iconName: WorkEntryIconName;
  toolIcon?: ToolActivityIcon | undefined;
  failed?: boolean | undefined;
  expanded: boolean;
  createdAt: string;
  timestampFormat: TimestampFormat;
  onToggle: () => void;
}) {
  const gt = useGT();
  const isNotebook = useConversationCapabilities().kind === "notebook";
  return (
    <button
      type="button"
      className={cn("oc-trigger oc-row-group group/timeline-row", isNotebook ? "gap-1" : "gap-2")}
      aria-label={
        props.failed ? gt("{label}, tool call failed", { label: props.label }) : props.label
      }
      aria-expanded={props.expanded}
      onClick={props.onToggle}
    >
      {isNotebook ? null : (
        <OcIconTile state={props.failed ? "failed" : "idle"}>
          <span key={props.iconName} className="oc-inline-suffix-in inline-flex">
            <ToolActivityIconView
              icon={props.toolIcon}
              fallbackName={props.iconName}
              className="size-3.5 shrink-0"
              muted={!props.failed}
            />
          </span>
        </OcIconTile>
      )}
      <span className="inline-flex min-w-0 shrink items-center gap-1">
        <span
          key={props.label}
          className={cn("oc-status-swap oc-truncate-fade min-w-0", isNotebook && "oc-text-muted")}
        >
          {props.label}
        </span>
        <OcTriangle open={props.expanded} className="ms-0.5" />
      </span>
      <span className="ms-auto flex shrink-0 items-center">
        <TimelineRowTimestamp createdAt={props.createdAt} timestampFormat={props.timestampFormat} />
      </span>
    </button>
  );
}

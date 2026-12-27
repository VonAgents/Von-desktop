import { OcSpring, type SpringSpec } from "../opencode/spring";

export interface SmoothScrollState {
  value: number;
  velocity: number;
}

export interface SmoothScrollStepResult {
  readonly next: number;
  readonly velocity: number;
  readonly settled: boolean;
}

const STREAM_SCROLL_SPRING: SpringSpec = { duration: 0.28, bounce: 0 };
const DEFAULT_SNAP_THRESHOLD_PX = 0.5;
const DEFAULT_MAX_CHASE_GAP_PX = 900;
const UPWARD_EXTERNAL_DRIFT_PX = 4;
const FORWARD_EXTERNAL_DRIFT_PX = 1.5;
const MIN_DT_S = 0.004;
const MAX_DT_S = 0.05;

/**
 * Pure critically-damped velocity-carrying scroll step for streaming auto-follow.
 * Keeps velocity continuous across discrete line-wrap height jumps so streaming
 * glides smoothly instead of micro-jerking on every new line. Never scrolls when
 * content shrinks (`target <= state.value`).
 */
export function stepSmoothScroll(
  state: SmoothScrollState,
  target: number,
  dtS: number,
  options?: {
    readonly snapThresholdPx?: number;
    readonly maxChaseGapPx?: number;
    readonly springSpec?: SpringSpec;
  },
): SmoothScrollStepResult {
  const snapThreshold = options?.snapThresholdPx ?? DEFAULT_SNAP_THRESHOLD_PX;
  const gap = target - state.value;
  if (gap <= 0) {
    return { next: state.value, velocity: 0, settled: true };
  }
  if (gap <= snapThreshold && Math.abs(state.velocity) < 12) {
    return { next: target, velocity: 0, settled: true };
  }
  const maxChaseGap = options?.maxChaseGapPx ?? DEFAULT_MAX_CHASE_GAP_PX;
  let value = state.value;
  let velocity = state.velocity;
  if (gap > maxChaseGap) {
    // Huge burst/paste: move close enough to finish gliding smoothly inside ~300ms.
    value = target - maxChaseGap * 0.45;
    velocity = 0;
  }
  const spring = new OcSpring(value, options?.springSpec ?? STREAM_SCROLL_SPRING);
  spring.velocity = velocity;
  spring.set(target);
  const dt = Math.min(MAX_DT_S, Math.max(MIN_DT_S, dtS));
  const rawNext = spring.step(dt);
  // Clamp monotonically so sub-pixel rounding or target shifts never overshoot backward/forward.
  const next = Math.min(target, Math.max(value, rawNext));
  const nextVelocity = next === target ? 0 : Math.max(0, spring.velocity);
  if (target - next <= snapThreshold && Math.abs(nextVelocity) < 12) {
    return { next: target, velocity: 0, settled: true };
  }
  return { next, velocity: nextVelocity, settled: false };
}

export interface SmoothStreamScrollController {
  /** Ensures the spring glide loop is running when content grew past the current scroll position. */
  readonly wake: () => void;
  /** Cancels any active glide immediately (user scroll, command navigation, thread swap). */
  readonly cancel: () => void;
  /** Stops the loop and clears state on unmount. */
  readonly dispose: () => void;
}

/**
 * Drives a silky, critically-damped downward spring glide on the timeline scroller while
 * live text streams or drains. Tolerates LegendList's small forward layout adjustments
 * without aborting the glide, and cancels immediately on explicit user scroll/navigation.
 */
export function attachSmoothStreamScroll(
  scrollNode: HTMLElement,
  isEnabled: () => boolean,
): SmoothStreamScrollController {
  let rafId: number | null = null;
  let lastFrameMs = 0;
  let state: SmoothScrollState = { value: scrollNode.scrollTop, velocity: 0 };
  let lastWritten: number | null = null;
  let disposed = false;

  const stop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    state = { value: scrollNode.scrollTop, velocity: 0 };
    lastWritten = null;
  };

  const step = (nowMs: number) => {
    rafId = null;
    if (disposed || !isEnabled()) {
      stop();
      return;
    }
    const actual = scrollNode.scrollTop;
    const target = Math.max(0, scrollNode.scrollHeight - scrollNode.clientHeight);
    // An unexpected upward jump means external navigation (scrollbar drag / anchor / browser clamp).
    if (lastWritten !== null && actual < lastWritten - UPWARD_EXTERNAL_DRIFT_PX) {
      stop();
      return;
    }
    // If LegendList nudged scrollTop forward during measurement, adopt it while keeping velocity.
    if (lastWritten !== null && actual > lastWritten + FORWARD_EXTERNAL_DRIFT_PX) {
      state = { value: actual, velocity: state.velocity };
    }
    const dtS = lastFrameMs > 0 ? (nowMs - lastFrameMs) / 1000 : 1 / 60;
    lastFrameMs = nowMs;

    const maxChaseGap = Math.max(DEFAULT_MAX_CHASE_GAP_PX, scrollNode.clientHeight * 1.5);
    const result = stepSmoothScroll(state, target, dtS, { maxChaseGapPx: maxChaseGap });
    state = { value: result.next, velocity: result.velocity };

    if (result.next <= actual && result.settled) {
      stop();
      return;
    }
    scrollNode.scrollTop = result.next;
    lastWritten = scrollNode.scrollTop;

    if (result.settled) {
      stop();
      return;
    }
    rafId = requestAnimationFrame(step);
  };

  const wake = () => {
    if (disposed || !isEnabled()) {
      stop();
      return;
    }
    const target = Math.max(0, scrollNode.scrollHeight - scrollNode.clientHeight);
    const actual = scrollNode.scrollTop;
    if (target - actual <= DEFAULT_SNAP_THRESHOLD_PX) {
      return;
    }
    if (rafId !== null) {
      return;
    }
    state = { value: actual, velocity: 0 };
    lastWritten = actual;
    lastFrameMs = performance.now();
    rafId = requestAnimationFrame(step);
  };

  const cancel = () => {
    stop();
  };

  const dispose = () => {
    disposed = true;
    stop();
  };

  return { wake, cancel, dispose };
}

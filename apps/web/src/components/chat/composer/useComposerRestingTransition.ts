import { observeResize } from "~/lib/observeResize";
import { shouldAnimateComposerRestingTransition } from "../../composer/composerFooterLayout";
import { useEffect, useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "../opencode/spring";

const COMPOSER_RESTING_TRANSITION_CLEANUP_BUFFER_MS = 50;
const COMPOSER_RESTING_TRANSITION_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const COMPOSER_SHRINK_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const COMPOSER_SHRINK_MIN_DELTA_PX = 18;
const COMPOSER_SHRINK_MIN_DURATION_MS = 140;
const COMPOSER_SHRINK_MAX_DURATION_MS = 200;
const COMPOSER_SHRINK_MS_PER_PX = 0.75;
const COMPOSER_WIDTH_STABLE_THRESHOLD_PX = 4;
const COMPOSER_RESTING_CONTROLS_ARRIVAL_DRIFT_PX = 4;

export function useComposerRestingTransition(
  isCollapsed: boolean,
  restingControlsRef: React.RefObject<HTMLDivElement | null>,
  onOverlayHeightChange: (height: number) => void,
  animationsActive: boolean,
  animationDurationMs: number,
) {
  const elementRef = useRef<HTMLDivElement>(null);
  const isCollapsedRef = useRef(isCollapsed);
  const previousCollapsedRef = useRef(isCollapsed);
  const previousHeightRef = useRef<number | null>(null);
  const previousWidthRef = useRef<number | null>(null);
  const shrinkAnimationActiveRef = useRef(false);
  const previousContentOffsetsRef = useRef<{
    promptFromTop: number | null;
    promptHeight: number | null;
    actionFromBottom: number | null;
    controlsFromBottom: number | null;
    controlsFromLeft: number | null;
    surfaceBottomInset: number | null;
  }>({
    promptFromTop: null,
    promptHeight: null,
    actionFromBottom: null,
    controlsFromBottom: null,
    controlsFromLeft: null,
    surfaceBottomInset: null,
  });
  const animationRef = useRef<Animation | null>(null);
  const animationTargetHeightRef = useRef<number | null>(null);
  const contentAnimationsRef = useRef<Animation[]>([]);
  const stateChangeAnimationsRef = useRef<Animation[]>([]);
  const pinnedOverlayRef = useRef<HTMLElement | null>(null);
  const shrinkingOverlayRef = useRef<HTMLElement | null>(null);
  const transitionCleanupTimeoutRef = useRef<number | null>(null);
  const transitionLayoutRequestRef = useRef(0);
  const hasCompletedInitialLayoutRef = useRef(false);

  const clearOverlayPin = () => {
    // The overlay belongs to the chat view and outlives this composer, so it
    // is remembered from pin time rather than re-resolved through a ref that
    // React may already have detached during unmount.
    const overlay = pinnedOverlayRef.current;
    pinnedOverlayRef.current = null;
    overlay?.style.removeProperty("height");
    overlay?.style.removeProperty("display");
    overlay?.style.removeProperty("flex-direction");
    overlay?.style.removeProperty("justify-content");
  };

  const clearTransitionStyles = () => {
    const element = elementRef.current;
    const surface = element?.querySelector<HTMLElement>('[data-chat-composer-surface="true"]');
    const footer = element?.querySelector<HTMLElement>('[data-chat-composer-footer="true"]');
    element?.style.removeProperty("overflow");
    element?.style.removeProperty("contain");
    surface?.style.removeProperty("height");
    surface?.style.removeProperty("position");
    surface?.style.removeProperty("inset-inline");
    surface?.style.removeProperty("bottom");
    footer?.style.removeProperty("position");
    footer?.style.removeProperty("top");
    footer?.style.removeProperty("bottom");
    footer?.style.removeProperty("left");
    footer?.style.removeProperty("right");
    footer?.style.removeProperty("height");
    shrinkAnimationActiveRef.current = false;
    const shrinkingOverlay = shrinkingOverlayRef.current;
    shrinkingOverlayRef.current = null;
    if (shrinkingOverlay) delete shrinkingOverlay.dataset.composerShrinking;
    clearOverlayPin();
  };

  /** Pins the inner surface at bottom:0 during shrink and defers overlay height publish until settle. */
  const animateComposerShrink = (startHeight: number, nextHeight: number) => {
    const element = elementRef.current;
    const surface = element?.querySelector<HTMLElement>('[data-chat-composer-surface="true"]');
    if (!element || !surface) return;
    if (transitionCleanupTimeoutRef.current !== null) {
      window.clearTimeout(transitionCleanupTimeoutRef.current);
      transitionCleanupTimeoutRef.current = null;
    }
    animationRef.current?.cancel();
    animationRef.current = null;
    for (const animation of contentAnimationsRef.current) animation.cancel();
    contentAnimationsRef.current = [];
    for (const animation of stateChangeAnimationsRef.current) animation.cancel();
    stateChangeAnimationsRef.current = [];
    clearTransitionStyles();

    const delta = startHeight - nextHeight;
    if (delta < COMPOSER_SHRINK_MIN_DELTA_PX) {
      animationTargetHeightRef.current = null;
      return;
    }
    const overlay = element.closest<HTMLElement>('[data-chat-composer-overlay="true"]');
    if (overlay) {
      // Suppress ChatView's overlay ResizeObserver while height animates; publish once on settle.
      overlay.dataset.composerShrinking = "true";
      shrinkingOverlayRef.current = overlay;
    }
    const duration = Math.round(
      Math.min(
        COMPOSER_SHRINK_MAX_DURATION_MS,
        Math.max(COMPOSER_SHRINK_MIN_DURATION_MS, delta * COMPOSER_SHRINK_MS_PER_PX),
      ),
    );
    element.style.contain = "layout style";
    element.style.overflow = "clip";
    surface.style.position = "absolute";
    surface.style.insetInline = "0";
    surface.style.bottom = "0";
    shrinkAnimationActiveRef.current = true;

    const animation = element.animate(
      [{ height: `${String(startHeight)}px` }, { height: `${String(nextHeight)}px` }],
      {
        duration,
        easing: COMPOSER_SHRINK_EASING,
        fill: "both",
      },
    );
    animationRef.current = animation;
    animationTargetHeightRef.current = nextHeight;

    const finishShrink = () => {
      if (animationRef.current !== animation) return;
      if (transitionCleanupTimeoutRef.current !== null) {
        window.clearTimeout(transitionCleanupTimeoutRef.current);
        transitionCleanupTimeoutRef.current = null;
      }
      animationRef.current = null;
      animationTargetHeightRef.current = null;
      animation.cancel();
      clearTransitionStyles();
      const settledOverlayHeight = overlay?.getBoundingClientRect().height ?? null;
      if (settledOverlayHeight !== null) {
        onOverlayHeightChange(settledOverlayHeight);
      }
    };
    void animation.finished.catch(() => undefined).then(finishShrink);
    transitionCleanupTimeoutRef.current = window.setTimeout(
      finishShrink,
      duration + COMPOSER_RESTING_TRANSITION_CLEANUP_BUFFER_MS,
    );
  };

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- mirrors the collapsed flag into a ref read by ResizeObserver callbacks and running animations
  useLayoutEffect(() => {
    isCollapsedRef.current = isCollapsed;
  });

  const transitionToCurrentGeometry = (stateChanged: boolean) => {
    const element = elementRef.current;
    const surface = element?.querySelector<HTMLElement>('[data-chat-composer-surface="true"]');
    if (!element || !surface) return;

    const nextIsCollapsed = isCollapsedRef.current;

    const visibleTransitionElement = (selector: string) =>
      Array.from(element.querySelectorAll<HTMLElement>(selector)).find(
        (candidate) => candidate.getClientRects().length > 0,
      ) ?? null;
    const prompt = visibleTransitionElement(
      '[data-composer-prompt-surface="true"], [data-chat-composer-transition-prompt="true"]',
    );
    const action = visibleTransitionElement('[data-chat-composer-transition-actions="true"]');
    const footer = element.querySelector<HTMLElement>('[data-chat-composer-footer="true"]');
    const continuousControls = element.dataset.inlineRestingControls === "true";
    const controls = nextIsCollapsed
      ? restingControlsRef.current
      : element.querySelector<HTMLElement>('[data-chat-composer-controls="footer"]');

    const interruptedAnimation = animationRef.current;
    const interruptedPromptTop = interruptedAnimation
      ? (prompt?.getBoundingClientRect().top ?? null)
      : null;
    const interruptedActionTop = interruptedAnimation
      ? (action?.getBoundingClientRect().top ?? null)
      : null;
    const interruptedControlsLeft = interruptedAnimation
      ? (controls?.getBoundingClientRect().left ?? null)
      : null;
    const interruptedControlsTop = interruptedAnimation
      ? (controls?.getBoundingClientRect().top ?? null)
      : null;
    const interruptedHeight = interruptedAnimation ? element.getBoundingClientRect().height : null;
    const interruptedTargetHeight = animationTargetHeightRef.current;
    const interruptedCurrentTime =
      typeof interruptedAnimation?.currentTime === "number"
        ? interruptedAnimation.currentTime
        : null;
    const interruptedDuration = interruptedAnimation?.effect?.getComputedTiming().duration;
    if (transitionCleanupTimeoutRef.current !== null) {
      window.clearTimeout(transitionCleanupTimeoutRef.current);
      transitionCleanupTimeoutRef.current = null;
    }
    interruptedAnimation?.cancel();
    animationRef.current = null;
    for (const animation of contentAnimationsRef.current) animation.cancel();
    contentAnimationsRef.current = [];
    if (stateChanged) {
      for (const animation of stateChangeAnimationsRef.current) animation.cancel();
      stateChangeAnimationsRef.current = [];
    }
    clearTransitionStyles();

    const nextRect = element.getBoundingClientRect();
    const nextHeight = nextRect.height;
    // The chat view resize-observes the overlay to place the timeline
    // inset, the scroll-to-end pill, and the mini player. Publishing the
    // destination height here turns that feedback into one update instead
    // of a ChatView re-render on every animation frame.
    const overlay = element.closest<HTMLElement>('[data-chat-composer-overlay="true"]');
    const overlayRect = overlay?.getBoundingClientRect();
    const overlayHeight = overlayRect?.height ?? null;
    if (overlayHeight !== null) {
      onOverlayHeightChange(overlayHeight);
    }
    const nextPromptRect = prompt?.getBoundingClientRect() ?? null;
    const nextPromptTop = nextPromptRect?.top ?? null;
    const nextActionTop = action?.getBoundingClientRect().top ?? null;
    const nextControlsRect = controls?.getBoundingClientRect() ?? null;
    const nextControlsTop = nextControlsRect?.top ?? null;
    const footerBottom = footer ? nextRect.bottom - footer.getBoundingClientRect().bottom : 1;
    const previousHeight = interruptedHeight ?? previousHeightRef.current;
    const targetChanged =
      interruptedTargetHeight === null || Math.abs(interruptedTargetHeight - nextHeight) >= 0.5;
    const shouldAnimate = shouldAnimateComposerRestingTransition({
      hasCompletedInitialLayout: hasCompletedInitialLayoutRef.current,
      stateChanged,
      hasInterruptedAnimation: interruptedHeight !== null,
    });

    if (
      shouldAnimate &&
      animationsActive &&
      previousHeight !== null &&
      Math.abs(previousHeight - nextHeight) >= 0.5
    ) {
      const remainingDuration =
        typeof interruptedDuration === "number" && interruptedCurrentTime !== null
          ? Math.max(1, interruptedDuration - interruptedCurrentTime)
          : animationDurationMs;
      const duration =
        interruptedHeight !== null && !targetChanged ? remainingDuration : animationDurationMs;
      element.style.overflow = "clip";
      surface.style.height = "100%";

      if (overlay && overlayHeight !== null) {
        overlay.style.height = `${String(overlayHeight)}px`;
        overlay.style.display = "flex";
        overlay.style.flexDirection = "column";
        overlay.style.justifyContent = "flex-end";
        pinnedOverlayRef.current = overlay;
      }

      if (footer) {
        footer.style.position = "absolute";
        footer.style.top = "auto";
        footer.style.bottom = `${String(footerBottom)}px`;
        footer.style.height = "3rem";
        if (nextIsCollapsed) {
          footer.style.left = "auto";
          footer.style.right = "1px";
        } else {
          footer.style.left = "1px";
          footer.style.right = "1px";
        }
      }

      const animation = element.animate(
        [{ height: `${previousHeight}px` }, { height: `${nextHeight}px` }],
        {
          duration,
          easing: COMPOSER_RESTING_TRANSITION_EASING,
          fill: "both",
        },
      );
      animationRef.current = animation;
      animationTargetHeightRef.current = nextHeight;

      const animatedRect = element.getBoundingClientRect();
      const previousBottom =
        overlayRect && previousContentOffsetsRef.current.surfaceBottomInset !== null
          ? overlayRect.bottom - previousContentOffsetsRef.current.surfaceBottomInset
          : animatedRect.bottom;
      const bottomShift = previousBottom - animatedRect.bottom;
      const previousPromptTop =
        interruptedPromptTop ??
        (previousContentOffsetsRef.current.promptFromTop === null
          ? null
          : animatedRect.top + bottomShift + previousContentOffsetsRef.current.promptFromTop);
      const previousActionTop =
        interruptedActionTop ??
        (previousContentOffsetsRef.current.actionFromBottom === null
          ? null
          : previousBottom - previousContentOffsetsRef.current.actionFromBottom);
      const contentAnimations: Animation[] = [];
      const animateContentPosition = (
        content: HTMLElement | null,
        previousTop: number | null,
        previousLeft: number | null = null,
      ) => {
        if (!content || previousTop === null) return;
        const rect = content.getBoundingClientRect();
        const offset = previousTop - rect.top;
        const offsetX = previousLeft === null ? 0 : previousLeft - rect.left;
        if (Math.abs(offset) < 0.5 && Math.abs(offsetX) < 0.5) return;
        contentAnimations.push(
          content.animate(
            [{ transform: `translate(${offsetX}px, ${offset}px)` }, { transform: "none" }],
            {
              duration,
              easing: COMPOSER_RESTING_TRANSITION_EASING,
            },
          ),
        );
      };
      animateContentPosition(prompt, previousPromptTop);
      animateContentPosition(action, previousActionTop);
      if (continuousControls) {
        const previousControlsTop =
          interruptedControlsTop ??
          (previousContentOffsetsRef.current.controlsFromBottom === null
            ? null
            : previousBottom - previousContentOffsetsRef.current.controlsFromBottom);
        const previousControlsLeft =
          interruptedControlsLeft ??
          (previousContentOffsetsRef.current.controlsFromLeft === null
            ? null
            : animatedRect.left + previousContentOffsetsRef.current.controlsFromLeft);
        animateContentPosition(controls, previousControlsTop, previousControlsLeft);
      }
      contentAnimationsRef.current = contentAnimations;

      if (stateChanged) {
        const stateChangeAnimations: Animation[] = [];

        const previousPromptHeight = previousContentOffsetsRef.current.promptHeight;
        if (
          !nextIsCollapsed &&
          prompt &&
          nextPromptRect &&
          previousPromptHeight !== null &&
          nextPromptRect.height - previousPromptHeight >= 0.5
        ) {
          const hiddenHeight = nextPromptRect.height - previousPromptHeight;
          stateChangeAnimations.push(
            prompt.animate(
              [
                { clipPath: `inset(0 0 ${String(hiddenHeight)}px 0)` },
                { clipPath: "inset(0 0 0 0)" },
              ],
              {
                duration,
                easing: COMPOSER_RESTING_TRANSITION_EASING,
              },
            ),
          );
        }

        const arrivingControls = nextIsCollapsed
          ? restingControlsRef.current
          : element.querySelector<HTMLElement>('[data-chat-composer-controls="footer"]');
        if (arrivingControls && !continuousControls) {
          const drift = nextIsCollapsed
            ? -COMPOSER_RESTING_CONTROLS_ARRIVAL_DRIFT_PX
            : COMPOSER_RESTING_CONTROLS_ARRIVAL_DRIFT_PX;
          stateChangeAnimations.push(
            arrivingControls.animate(
              [
                { opacity: 0, transform: `translateY(${String(drift)}px)` },
                { opacity: 1, transform: "none" },
              ],
              {
                duration: nextIsCollapsed ? duration : duration / 2,
                delay: nextIsCollapsed ? 0 : duration / 2,
                fill: "backwards",
                easing: COMPOSER_RESTING_TRANSITION_EASING,
              },
            ),
          );
        }

        const arrivingImagePreviews = nextIsCollapsed
          ? Array.from(
              element.querySelectorAll<HTMLElement>('[data-chat-composer-resting-images="true"]'),
            )
          : Array.from(
              element.querySelectorAll<HTMLElement>('[data-chat-composer-expanded-image="true"]'),
            );
        for (const imagePreview of arrivingImagePreviews) {
          stateChangeAnimations.push(
            imagePreview.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: nextIsCollapsed ? duration : duration / 2,
              delay: nextIsCollapsed ? 0 : duration / 2,
              fill: "backwards",
              easing: COMPOSER_RESTING_TRANSITION_EASING,
            }),
          );
        }
        stateChangeAnimationsRef.current = stateChangeAnimations;
      }

      const finishTransition = (cancelAnimations: boolean) => {
        if (animationRef.current !== animation) return;
        if (transitionCleanupTimeoutRef.current !== null) {
          window.clearTimeout(transitionCleanupTimeoutRef.current);
          transitionCleanupTimeoutRef.current = null;
        }
        if (cancelAnimations) {
          animation.cancel();
          for (const contentAnimation of contentAnimationsRef.current) {
            contentAnimation.cancel();
          }
          for (const stateChangeAnimation of stateChangeAnimationsRef.current) {
            stateChangeAnimation.cancel();
          }
        }
        animationRef.current = null;
        animationTargetHeightRef.current = null;
        contentAnimationsRef.current = [];
        stateChangeAnimationsRef.current = [];
        animation.cancel();
        clearTransitionStyles();
      };
      void animation.finished.catch(() => undefined).then(() => finishTransition(false));
      // A suspended document timeline can leave `finished` pending while
      // these measurement styles remain active. Wall-clock cleanup makes
      // the natural layout the eventual source of truth in that case.
      transitionCleanupTimeoutRef.current = window.setTimeout(
        () => finishTransition(true),
        duration + COMPOSER_RESTING_TRANSITION_CLEANUP_BUFFER_MS,
      );
    } else {
      animationTargetHeightRef.current = null;
    }

    previousCollapsedRef.current = nextIsCollapsed;
    previousHeightRef.current = nextHeight;
    previousWidthRef.current = nextRect.width;
    previousContentOffsetsRef.current = {
      promptFromTop: nextPromptTop === null ? null : nextPromptTop - nextRect.top,
      promptHeight: nextPromptRect?.height ?? null,
      actionFromBottom: nextActionTop === null ? null : nextRect.bottom - nextActionTop,
      controlsFromBottom: nextControlsTop === null ? null : nextRect.bottom - nextControlsTop,
      controlsFromLeft: nextControlsRect === null ? null : nextControlsRect.left - nextRect.left,
      surfaceBottomInset: overlayRect ? overlayRect.bottom - nextRect.bottom : null,
    };
  };

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- runs the FLIP animation against committed DOM geometry before paint when the collapsed state changes
  useLayoutEffect(() => {
    const requestId = transitionLayoutRequestRef.current + 1;
    transitionLayoutRequestRef.current = requestId;
    const stateChanged = previousCollapsedRef.current !== isCollapsed;
    // A non-Git context strip enters or leaves flow through ChatView state in
    // an earlier layout effect. Let React flush that parent update before the
    // FLIP reads its destination geometry, while still running before paint.
    queueMicrotask(() => {
      if (transitionLayoutRequestRef.current !== requestId) return;
      transitionToCurrentGeometry(stateChanged);
    });
    return () => {
      if (transitionLayoutRequestRef.current === requestId) {
        transitionLayoutRequestRef.current += 1;
      }
    };
  }, [isCollapsed, transitionToCurrentGeometry]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- observes composer and body resize to record geometry and retarget a running animation
  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    const body = element.querySelector<HTMLElement>('[data-chat-composer-body="true"]');
    return observeResize(
      body ? [element, body] : element,
      (entries) => {
        if (animationRef.current) {
          if (body && entries.some((entry) => entry.target === body)) {
            if (shrinkAnimationActiveRef.current) {
              // Cancel the shrink immediately when content changes (e.g. typing/pasting mid-shrink)
              // so the composer never clips or lags behind new input.
              const active = animationRef.current;
              const currentHeight = element.getBoundingClientRect().height;
              if (transitionCleanupTimeoutRef.current !== null) {
                window.clearTimeout(transitionCleanupTimeoutRef.current);
                transitionCleanupTimeoutRef.current = null;
              }
              animationRef.current = null;
              animationTargetHeightRef.current = null;
              active.cancel();
              clearTransitionStyles();
              const naturalRect = element.getBoundingClientRect();
              const naturalHeight = naturalRect.height;
              const prevWidth = previousWidthRef.current;
              previousHeightRef.current = naturalHeight;
              previousWidthRef.current = naturalRect.width;
              if (
                animationsActive &&
                !prefersReducedMotion() &&
                !isCollapsedRef.current &&
                prevWidth !== null &&
                Math.abs(naturalRect.width - prevWidth) < COMPOSER_WIDTH_STABLE_THRESHOLD_PX &&
                currentHeight - naturalHeight >= COMPOSER_SHRINK_MIN_DELTA_PX
              ) {
                animateComposerShrink(currentHeight, naturalHeight);
              }
              return;
            }
            transitionToCurrentGeometry(false);
          }
          return;
        }
        const elementRect = element.getBoundingClientRect();
        const prevHeight = previousHeightRef.current;
        const prevWidth = previousWidthRef.current;
        const shouldShrinkSmoothly =
          hasCompletedInitialLayoutRef.current &&
          animationsActive &&
          !prefersReducedMotion() &&
          !isCollapsedRef.current &&
          prevHeight !== null &&
          prevWidth !== null &&
          Math.abs(elementRect.width - prevWidth) < COMPOSER_WIDTH_STABLE_THRESHOLD_PX &&
          prevHeight - elementRect.height >= COMPOSER_SHRINK_MIN_DELTA_PX;
        if (shouldShrinkSmoothly) {
          previousHeightRef.current = elementRect.height;
          previousWidthRef.current = elementRect.width;
          animateComposerShrink(prevHeight, elementRect.height);
          return;
        }
        const visibleTransitionElement = (selector: string) =>
          Array.from(element.querySelectorAll<HTMLElement>(selector)).find(
            (candidate) => candidate.getClientRects().length > 0,
          ) ?? null;
        const promptRect = visibleTransitionElement(
          '[data-composer-prompt-surface="true"], [data-chat-composer-transition-prompt="true"]',
        )?.getBoundingClientRect();
        const actionTop = visibleTransitionElement(
          '[data-chat-composer-transition-actions="true"]',
        )?.getBoundingClientRect().top;
        const controlsRect = (
          isCollapsedRef.current
            ? restingControlsRef.current
            : visibleTransitionElement('[data-chat-composer-controls="footer"]')
        )?.getBoundingClientRect();
        previousHeightRef.current = elementRect.height;
        previousWidthRef.current = elementRect.width;
        previousContentOffsetsRef.current = {
          promptFromTop: promptRect === undefined ? null : promptRect.top - elementRect.top,
          promptHeight: promptRect?.height ?? null,
          actionFromBottom: actionTop === undefined ? null : elementRect.bottom - actionTop,
          controlsFromBottom:
            controlsRect === undefined ? null : elementRect.bottom - controlsRect.top,
          controlsFromLeft:
            controlsRect === undefined ? null : controlsRect.left - elementRect.left,
          surfaceBottomInset:
            (element
              .closest<HTMLElement>('[data-chat-composer-overlay="true"]')
              ?.getBoundingClientRect().bottom ?? elementRect.bottom) - elementRect.bottom,
        };
      },
      { flush: false },
    );
  }, [
    animateComposerShrink,
    animationsActive,
    clearTransitionStyles,
    restingControlsRef,
    transitionToCurrentGeometry,
  ]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- clears the cleanup timer, cancels Web Animations and strips inline transition styles on unmount
  useEffect(() => {
    hasCompletedInitialLayoutRef.current = true;
    return () => {
      if (transitionCleanupTimeoutRef.current !== null) {
        window.clearTimeout(transitionCleanupTimeoutRef.current);
        transitionCleanupTimeoutRef.current = null;
      }
      animationRef.current?.cancel();
      animationRef.current = null;
      animationTargetHeightRef.current = null;
      for (const animation of contentAnimationsRef.current) animation.cancel();
      contentAnimationsRef.current = [];
      for (const animation of stateChangeAnimationsRef.current) animation.cancel();
      stateChangeAnimationsRef.current = [];
      clearTransitionStyles();
    };
  }, [clearTransitionStyles]);

  return elementRef;
}

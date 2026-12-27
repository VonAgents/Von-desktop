import type { VoiceInputState } from "@von/client-runtime/voice-input";
import { memo, useEffect, useRef } from "react";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";

const BAR_COUNT = 9;
const BAR_WIDTH = 4;
const BAR_GAP = 3;
const BAR_PAD_X = 4;
const SVG_WIDTH = BAR_PAD_X * 2 + BAR_COUNT * BAR_WIDTH + (BAR_COUNT - 1) * BAR_GAP;
const SVG_HEIGHT = 22;
const SVG_CENTER_Y = SVG_HEIGHT / 2;
const REST_HEIGHT = 4;
const MAX_HEIGHT = 18;
// Symmetric Wispr Flow–style envelope peaking at the center bar.
const BAR_WEIGHTS = [0.38, 0.62, 0.84, 0.96, 1, 0.96, 0.84, 0.62, 0.38] as const;
const BAR_PHASES = [0.0, 0.7, 1.4, 2.1, 2.8, 2.1, 1.4, 0.7, 0.0] as const;
const BAR_XS = Array.from(
  { length: BAR_COUNT },
  (_, index) => BAR_PAD_X + index * (BAR_WIDTH + BAR_GAP),
);

/**
 * Floating Wispr Flow–style capsule above the composer rendered with crisp SVG
 * rounded bars that rest as exact 4×4 vector circles and expand symmetrically
 * from the center with live microphone levels. Zero text clutter.
 */
export const VoiceFlowPill = memo(function VoiceFlowPill(props: {
  readonly phase: VoiceInputState["phase"];
  readonly level: number;
  readonly placement?: "above" | "below";
}) {
  const { phase, level, placement = "above" } = props;
  const open =
    phase === "preparing" ||
    phase === "recording" ||
    phase === "transcribing" ||
    phase === "post-processing";
  const isRecording = phase === "recording";
  const isWaveIdle =
    phase === "preparing" || phase === "transcribing" || phase === "post-processing";
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const rectsRef = useRef<Array<SVGRectElement | null>>([]);
  const levelRef = useRef(level);
  const heightsRef = useRef(Array<number>(BAR_COUNT).fill(REST_HEIGHT));
  const opacitiesRef = useRef(Array<number>(BAR_COUNT).fill(0.85));

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- keeps latest microphone level available to the active rAF smoothing loop without restarting it
  useEffect(() => {
    levelRef.current = level;
  }, [level]);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- animates SVG vector circles into smooth symmetric sound-wave bars directly on the DOM while recording
  useEffect(() => {
    const rects = rectsRef.current;
    const resetResting = () => {
      for (let i = 0; i < BAR_COUNT; i++) {
        heightsRef.current[i] = REST_HEIGHT;
        opacitiesRef.current[i] = 0.85;
        const rect = rects[i];
        if (!rect) continue;
        rect.setAttribute("y", String(SVG_CENTER_Y - REST_HEIGHT / 2));
        rect.setAttribute("height", String(REST_HEIGHT));
        rect.setAttribute("opacity", "0.85");
      }
    };

    if (!isRecording) {
      resetResting();
      return;
    }

    let rafId = 0;
    let time = 0;
    let lastMs = performance.now();

    const frame = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      time += dt;

      const raw = levelRef.current;
      // Gently compress conversational mic levels so soft speech visibly dances.
      const energy = raw > 0.015 ? Math.pow(Math.min(1, raw * 2.1), 0.72) : 0;
      const alpha = 1 - Math.exp(-dt * 14);

      for (let i = 0; i < BAR_COUNT; i++) {
        const rect = rects[i];
        if (!rect) continue;
        const weight = BAR_WEIGHTS[i] ?? 0.5;
        const phaseOffset = BAR_PHASES[i] ?? 0;

        let targetHeight = REST_HEIGHT;
        let targetOpacity = 0.8;
        if (energy > 0) {
          targetOpacity = 0.85 + Math.min(0.15, energy * weight * 0.2);
          if (!prefersReducedMotion) {
            const wave = 0.82 + 0.18 * Math.sin(time * 5.0 + phaseOffset);
            targetHeight = REST_HEIGHT + (MAX_HEIGHT - REST_HEIGHT) * energy * weight * wave;
          }
        }

        const nextHeight = heightsRef.current[i]! + (targetHeight - heightsRef.current[i]!) * alpha;
        const nextOpacity =
          opacitiesRef.current[i]! + (targetOpacity - opacitiesRef.current[i]!) * alpha;
        heightsRef.current[i] =
          Math.abs(nextHeight - REST_HEIGHT) < 0.05 && energy === 0 ? REST_HEIGHT : nextHeight;
        opacitiesRef.current[i] = nextOpacity;

        const h = heightsRef.current[i]!;
        rect.setAttribute("y", (SVG_CENTER_Y - h / 2).toFixed(2));
        rect.setAttribute("height", h.toFixed(2));
        rect.setAttribute("opacity", nextOpacity.toFixed(3));
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [isRecording, prefersReducedMotion]);

  return (
    <div
      aria-hidden="true"
      data-slot="voice-flow-pill"
      data-open={open ? "true" : "false"}
      data-phase={phase}
      className={cn(
        "oc-voice-flow-pill pointer-events-none absolute left-1/2 z-50 flex h-8 -translate-x-1/2 items-center justify-center rounded-full border border-foreground/22 bg-popover px-3 text-foreground shadow-lg",
        placement === "below" ? "top-full mt-3" : "bottom-full mb-2.5",
      )}
    >
      <svg
        width={SVG_WIDTH}
        height={SVG_HEIGHT}
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        className="overflow-visible"
        aria-hidden="true"
      >
        {BAR_XS.map((x, index) => (
          <rect
            key={x}
            ref={(node) => {
              rectsRef.current[index] = node;
            }}
            x={x}
            y={SVG_CENTER_Y - REST_HEIGHT / 2}
            width={BAR_WIDTH}
            height={REST_HEIGHT}
            rx={BAR_WIDTH / 2}
            fill="currentColor"
            opacity={0.85}
            className={cn(isWaveIdle && "oc-voice-flow-circle-idle")}
            style={isWaveIdle ? { animationDelay: `${index * 65}ms` } : undefined}
          />
        ))}
      </svg>
    </div>
  );
});

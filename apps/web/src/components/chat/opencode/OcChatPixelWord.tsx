import { type CSSProperties, useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import {
  hashThinkingToken,
  pickInitialChatThinkingWord,
  pickNextChatThinkingWord,
} from "./chatThinkingWords";
import { prefersReducedMotion } from "./spring";

const RECENT_HISTORY_LIMIT = 24;
const ENTER_DURATION_MS = 560;
const EXIT_DURATION_MS = 380;
const MIN_HOLD_MS = 2200;
const HOLD_JITTER_MS = 1800;
const REDUCED_HOLD_MS = 3800;
const REDUCED_SWAP_MS = 260;
const ENTER_STAGGER_SPREAD_MS = 280;
const EXIT_STAGGER_SPREAD_MS = 180;

type Phase = "enter" | "hold" | "exit";

interface GlyphCell {
  readonly ch: string;
  readonly key: string;
  readonly enterDelayMs: number;
  readonly exitDelayMs: number;
  readonly isSpace: boolean;
}

function buildGlyphCells(word: string): ReadonlyArray<GlyphCell> {
  const seed = hashThinkingToken(word);
  return Array.from(word).map((ch, index) => {
    const enterHash = hashThinkingToken(`${seed}:in:${index}:${ch}`);
    const exitHash = hashThinkingToken(`${seed}:out:${index}:${ch}`);
    return {
      ch: ch === " " ? "\u00a0" : ch,
      key: `${index}:${ch}`,
      enterDelayMs: enterHash % ENTER_STAGGER_SPREAD_MS,
      exitDelayMs: exitHash % EXIT_STAGGER_SPREAD_MS,
      isSpace: ch === " ",
    };
  });
}

function nextHoldMs(): number {
  if (prefersReducedMotion()) return REDUCED_HOLD_MS;
  return MIN_HOLD_MS + Math.floor(Math.random() * HOLD_JITTER_MS);
}

/**
 * Randomly cycles through 3,000+ calm thinking words beside the Chat crescent logo
 * using a crisp, scattered pixel-stepped enter/exit reveal (compositor opacity + transform only).
 */
export function OcChatPixelWord({
  seed = "chat",
  active = true,
  className,
}: {
  readonly seed?: string | undefined;
  readonly active?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  const [word, setWord] = useState(() => pickInitialChatThinkingWord(seed));
  const [phase, setPhase] = useState<Phase>("enter");
  const recentRef = useRef<string[]>([word]);
  const prevSeedRef = useRef(seed);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- cycles random thinking words on a timer while Chat turn is active
  useEffect(() => {
    if (!active) return;

    let timerId: number | null = null;
    const clearPending = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const schedule = (fn: () => void, ms: number) => {
      clearPending();
      timerId = window.setTimeout(fn, ms);
    };

    const startWord = (nextWord: string) => {
      recentRef.current = [...recentRef.current.slice(-(RECENT_HISTORY_LIMIT - 1)), nextWord];
      setWord(nextWord);
      setPhase("enter");
      const enterMs = prefersReducedMotion() ? REDUCED_SWAP_MS : ENTER_DURATION_MS;
      schedule(() => {
        setPhase("hold");
        schedule(() => {
          setPhase("exit");
          const exitMs = prefersReducedMotion() ? REDUCED_SWAP_MS : EXIT_DURATION_MS;
          schedule(() => {
            startWord(pickNextChatThinkingWord(recentRef.current));
          }, exitMs);
        }, nextHoldMs());
      }, enterMs);
    };

    if (prevSeedRef.current !== seed) {
      prevSeedRef.current = seed;
      startWord(pickNextChatThinkingWord(recentRef.current));
    } else {
      setPhase("enter");
      const enterMs = prefersReducedMotion() ? REDUCED_SWAP_MS : ENTER_DURATION_MS;
      schedule(() => {
        setPhase("hold");
        schedule(() => {
          setPhase("exit");
          const exitMs = prefersReducedMotion() ? REDUCED_SWAP_MS : EXIT_DURATION_MS;
          schedule(() => {
            startWord(pickNextChatThinkingWord(recentRef.current));
          }, exitMs);
        }, nextHoldMs());
      }, enterMs);
    }

    return clearPending;
  }, [active, seed]);

  const glyphs = buildGlyphCells(word);

  return (
    <span
      className={cn("oc-pixel-word", className)}
      data-phase={phase}
      aria-label={word}
      role="status"
      aria-live="off"
    >
      {glyphs.map((cell) => {
        if (cell.isSpace) {
          return (
            <span key={cell.key} aria-hidden="true" className="oc-pixel-space">
              {cell.ch}
            </span>
          );
        }
        const style = {
          "--oc-px-in-delay": `${cell.enterDelayMs}ms`,
          "--oc-px-out-delay": `${cell.exitDelayMs}ms`,
        } as CSSProperties;
        return (
          <span
            key={`${word}:${cell.key}`}
            aria-hidden="true"
            className="oc-pixel-cell"
            style={style}
          >
            <span className="oc-pixel-glyph">{cell.ch}</span>
            <span className="oc-pixel-tile" />
          </span>
        );
      })}
    </span>
  );
}

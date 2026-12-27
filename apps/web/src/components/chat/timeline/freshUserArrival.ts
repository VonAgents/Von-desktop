const STRICT_MODE_RECLAIM_WINDOW_MS = 250;
const MAX_ANIMATED_IDS = 256;

export interface FreshUserArrivalTracker {
  /** Returns whether this freshly sent user message should play its entrance once. */
  claim(id: string, createdAt: string, now?: number): boolean;
}

/**
 * Tracks which user messages have already played their send entrance so virtualized
 * list recycling, thread switches, and history loads never replay it. Allows React
 * StrictMode's immediate second state-initializer call to keep the animation active.
 */
export function createFreshUserArrivalTracker(): FreshUserArrivalTracker {
  const animatedArrivalIds = new Map<string, number>();
  return {
    claim(id, createdAt, now = Date.now()) {
      const previousClaim = animatedArrivalIds.get(id);
      if (previousClaim !== undefined) {
        return now - previousClaim < STRICT_MODE_RECLAIM_WINDOW_MS;
      }
      const createdMs = Date.parse(createdAt);
      if (!Number.isFinite(createdMs)) return false;
      const ageMs = now - createdMs;
      // Allow modest server/client clock skew so freshly sent prompts never skip their entrance.
      if (ageMs < -5_000 || ageMs >= 4_000) return false;
      animatedArrivalIds.set(id, now);
      if (animatedArrivalIds.size > MAX_ANIMATED_IDS) {
        const oldest = animatedArrivalIds.keys().next().value;
        if (oldest !== undefined) animatedArrivalIds.delete(oldest);
      }
      return true;
    },
  };
}

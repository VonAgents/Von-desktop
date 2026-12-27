import { describe, expect, it } from "vite-plus/test";
import { createFreshUserArrivalTracker } from "./freshUserArrival";

describe("createFreshUserArrivalTracker", () => {
  const createdAt = "2026-12-27T12:00:00.000Z";
  const createdMs = Date.parse(createdAt);

  it("allows a fresh send to animate exactly once", () => {
    const tracker = createFreshUserArrivalTracker();
    expect(tracker.claim("m1", createdAt, createdMs + 40)).toBe(true);
    // Virtualized recycling or thread re-open later must not replay the entrance.
    expect(tracker.claim("m1", createdAt, createdMs + 900)).toBe(false);
  });

  it("keeps StrictMode's immediate reclaim active", () => {
    const tracker = createFreshUserArrivalTracker();
    expect(tracker.claim("m1", createdAt, createdMs + 40)).toBe(true);
    expect(tracker.claim("m1", createdAt, createdMs + 90)).toBe(true);
  });

  it("blocks old history and invalid timestamps", () => {
    const tracker = createFreshUserArrivalTracker();
    expect(tracker.claim("old", createdAt, createdMs + 4_000)).toBe(false);
    expect(tracker.claim("invalid", "not-a-date", createdMs)).toBe(false);
  });

  it("tolerates modest server/client clock skew into the future", () => {
    const tracker = createFreshUserArrivalTracker();
    expect(tracker.claim("skew", createdAt, createdMs - 1_500)).toBe(true);
    expect(tracker.claim("too-far", createdAt, createdMs - 6_000)).toBe(false);
  });

  it("evicts the oldest claims beyond the cap", () => {
    const tracker = createFreshUserArrivalTracker();
    for (let index = 0; index < 257; index += 1) {
      expect(tracker.claim(`m${index}`, createdAt, createdMs + 10 + index)).toBe(true);
    }
    // m0 was evicted, so its entry is treated as a fresh claim rather than a >250ms replay.
    expect(tracker.claim("m0", createdAt, createdMs + 300)).toBe(true);
  });
});

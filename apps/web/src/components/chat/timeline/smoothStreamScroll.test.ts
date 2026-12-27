import { describe, expect, it } from "vite-plus/test";
import { stepSmoothScroll, type SmoothScrollState } from "./smoothStreamScroll";

describe("stepSmoothScroll", () => {
  it("glides smoothly with continuous velocity and zero overshoot", () => {
    let state: SmoothScrollState = { value: 0, velocity: 0 };
    const target = 160;
    let settled = false;
    let frames = 0;

    while (!settled && frames < 120) {
      const result = stepSmoothScroll(state, target, 1 / 60);
      expect(result.next).toBeGreaterThanOrEqual(state.value);
      expect(result.next).toBeLessThanOrEqual(target);
      state = { value: result.next, velocity: result.velocity };
      settled = result.settled;
      frames += 1;
    }

    expect(settled).toBe(true);
    expect(state.value).toBe(target);
    expect(state.velocity).toBe(0);
    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(60);
  });

  it("preserves velocity across line-wrap target jumps without jerking backward", () => {
    let state: SmoothScrollState = { value: 0, velocity: 0 };
    for (let i = 0; i < 6; i += 1) {
      const step = stepSmoothScroll(state, 100, 1 / 60);
      state = { value: step.next, velocity: step.velocity };
    }
    const velocityBeforeJump = state.velocity;
    expect(velocityBeforeJump).toBeGreaterThan(0);

    // Next line wraps (+24px): velocity continues smoothly forward from the current speed.
    const afterWrap = stepSmoothScroll(state, 124, 1 / 60);
    expect(afterWrap.next).toBeGreaterThan(state.value);
    expect(afterWrap.velocity).toBeGreaterThanOrEqual(velocityBeforeJump * 0.9);
  });

  it("never scrolls when content shrinks or is already settled", () => {
    expect(stepSmoothScroll({ value: 500, velocity: 40 }, 420, 1 / 60)).toEqual({
      next: 500,
      velocity: 0,
      settled: true,
    });
    expect(stepSmoothScroll({ value: 500, velocity: 0 }, 500, 1 / 60)).toEqual({
      next: 500,
      velocity: 0,
      settled: true,
    });
  });

  it("jumps closer before gliding when a massive burst arrives", () => {
    const result = stepSmoothScroll({ value: 0, velocity: 0 }, 3000, 1 / 60, {
      maxChaseGapPx: 900,
    });
    expect(result.settled).toBe(false);
    expect(result.next).toBeGreaterThan(2500);
    expect(result.next).toBeLessThan(3000);
  });

  it("produces consistent motion across 60Hz and 120Hz frame steps", () => {
    const one60Hz = stepSmoothScroll({ value: 0, velocity: 0 }, 200, 1 / 60).next;
    const half = stepSmoothScroll({ value: 0, velocity: 0 }, 200, 1 / 120);
    const two120Hz = stepSmoothScroll(
      { value: half.next, velocity: half.velocity },
      200,
      1 / 120,
    ).next;
    expect(two120Hz).toBeCloseTo(one60Hz, 4);
  });
});

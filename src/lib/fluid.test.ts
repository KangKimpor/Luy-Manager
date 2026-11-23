import { describe, expect, it } from "vitest";

import { project, rubberband, springPath } from "@/lib/fluid";

describe("project", () => {
  it("lands further along the direction of travel as speed grows", () => {
    expect(project(0)).toBe(0);
    expect(project(1000)).toBeGreaterThan(project(500));
    expect(project(-1000)).toBeCloseTo(-project(1000), 6);
  });

  it("matches the exponential decay form, not v squared over two a", () => {
    // 1000 px/s at the standard 0.998 rate coasts 499 px.
    expect(project(1000)).toBeCloseTo(499, 0);
  });

  it("coasts less at a faster deceleration rate", () => {
    expect(project(1000, 0.99)).toBeLessThan(project(1000, 0.998));
  });
});

describe("rubberband", () => {
  it("does not move at the edge", () => {
    expect(rubberband(0, 400)).toBe(0);
  });

  it("follows the finger less and less the further it is pulled", () => {
    const near = rubberband(20, 400) / 20;
    const far = rubberband(200, 400) / 200;
    expect(far).toBeLessThan(near);
  });

  it("never lets the content travel past the dimension, however far the pull", () => {
    expect(rubberband(10_000, 400)).toBeLessThan(400);
  });

  it("keeps the sign of the pull", () => {
    expect(rubberband(-50, 400)).toBeLessThan(0);
    expect(rubberband(-50, 400)).toBeCloseTo(-rubberband(50, 400), 6);
  });
});

describe("springPath", () => {
  it("starts where the element is and ends exactly on the target", () => {
    const { values } = springPath({ from: 120, to: 0 });
    expect(values[0]).toBe(120);
    expect(values.at(-1)).toBe(0);
  });

  it("does not overshoot when critically damped", () => {
    const { values } = springPath({ from: 300, to: 0, dampingRatio: 1 });
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
  });

  it("overshoots when under-damped, as a flicked card should", () => {
    const { values } = springPath({ from: 300, to: 0, dampingRatio: 0.6, response: 0.4 });
    expect(Math.min(...values)).toBeLessThan(0);
  });

  it("carries the release velocity into the first frames", () => {
    const still = springPath({ from: 0, to: 300, velocity: 0 });
    const flicked = springPath({ from: 0, to: 300, velocity: 2000 });
    expect(flicked.values[1]).toBeGreaterThan(still.values[1]);
  });

  it("settles sooner with a smaller response", () => {
    const slow = springPath({ from: 300, to: 0, response: 0.5 });
    const quick = springPath({ from: 300, to: 0, response: 0.25 });
    expect(quick.duration).toBeLessThan(slow.duration);
  });

  it("stops on crossing stopAt so a dismissed sheet leaves at speed", () => {
    const { values } = springPath({ from: 0, to: 560, stopAt: 500, response: 0.3 });
    expect(values.at(-1)).toBe(500);
    expect(Math.max(...values.slice(0, -1))).toBeLessThan(500);
  });

  it("returns a single settled frame when already at rest on the target", () => {
    const { values, duration } = springPath({ from: 0, to: 0 });
    expect(values.at(0)).toBe(0);
    expect(values.at(-1)).toBe(0);
    expect(duration).toBeLessThanOrEqual(20);
  });
});

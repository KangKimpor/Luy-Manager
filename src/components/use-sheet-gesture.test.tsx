import { act, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSheetGesture } from "./use-sheet-gesture";

interface FakeAnimation {
  keyframes: Keyframe[] | PropertyIndexedKeyframes;
  options: KeyframeAnimationOptions;
  onfinish: (() => void) | null;
  cancel: ReturnType<typeof vi.fn>;
  finish: () => void;
}

function createAnimationMock() {
  const created: FakeAnimation[] = [];
  const animate = vi.fn((keyframes: Keyframe[] | PropertyIndexedKeyframes, options?: KeyframeAnimationOptions) => {
    const animation: FakeAnimation = {
      keyframes,
      options: options ?? {},
      onfinish: null,
      cancel: vi.fn(),
      finish() {
        animation.onfinish?.();
      },
    };
    created.push(animation);
    return animation as unknown as Animation;
  });
  return { animate, created };
}

function dispatchPointer(
  target: Element,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  {
    pointerId = 1,
    button = 0,
    clientX = 0,
    clientY = 0,
    timeStamp = 0,
  }: {
    pointerId?: number;
    button?: number;
    clientX?: number;
    clientY?: number;
    timeStamp?: number;
  } = {},
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    button: { value: button },
    clientX: { value: clientX },
    clientY: { value: clientY },
    timeStamp: { value: timeStamp },
  });
  fireEvent(target, event);
}

function parseTranslateY(transform: string): number {
  const match = transform.match(/translate3d\(\s*[^,]+,\s*(-?[\d.]+)px/);
  if (!match) throw new Error(`Expected translate3d transform, received "${transform}"`);
  return Number.parseFloat(match[1]);
}

function mockReducedMotion(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function Harness({
  onDismiss,
  onReady,
}: {
  onDismiss: () => void;
  onReady?: (api: { dismiss: () => void }) => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheet = useSheetGesture({ panelRef, scrimRef, scrollRef, onDismiss });
  onReady?.({ dismiss: sheet.dismiss });

  return (
    <div>
      <div ref={scrimRef} data-testid="scrim" />
      <div ref={panelRef} data-testid="panel" {...sheet.panelProps}>
        <div data-testid="grip" {...sheet.gripProps} />
        <div ref={scrollRef} data-testid="scroll">
          <button type="button" data-testid="row">
            Row
          </button>
        </div>
      </div>
    </div>
  );
}

function setupSheet({ height = 400 } = {}) {
  const onDismiss = vi.fn();
  let dismiss = () => {};
  const { container, unmount } = render(<Harness onDismiss={onDismiss} onReady={(api) => { dismiss = api.dismiss; }} />);

  const panel = container.querySelector("[data-testid='panel']") as HTMLElement;
  const grip = container.querySelector("[data-testid='grip']") as HTMLElement;
  const scrim = container.querySelector("[data-testid='scrim']") as HTMLElement;
  const scroll = container.querySelector("[data-testid='scroll']") as HTMLElement;
  const row = container.querySelector("[data-testid='row']") as HTMLElement;

  Object.defineProperty(panel, "offsetHeight", { value: height, configurable: true });
  const panelAnim = createAnimationMock();
  const scrimAnim = createAnimationMock();
  panel.animate = panelAnim.animate;
  scrim.animate = scrimAnim.animate;

  return {
    panel,
    grip,
    scrim,
    scroll,
    row,
    onDismiss,
    dismiss: () => dismiss(),
    unmount,
    panelAnim,
    scrimAnim,
  };
}

beforeEach(() => {
  mockReducedMotion(false);
});

describe("useSheetGesture", () => {
  it("tracks downward drags 1:1 and links scrim opacity to drag progress", () => {
    const { panel, grip, scrim } = setupSheet({ height: 400 });

    dispatchPointer(grip, "pointerdown", { clientY: 100, timeStamp: 1000 });
    expect(panel.style.transform).toBe("translate3d(0, 0px, 0)");
    expect(scrim.style.opacity).toBe("1");

    dispatchPointer(grip, "pointermove", { clientY: 200, timeStamp: 1016 });
    expect(parseTranslateY(panel.style.transform)).toBeCloseTo(100, 3);
    expect(Number.parseFloat(scrim.style.opacity)).toBeCloseTo(0.75, 3);

    dispatchPointer(grip, "pointermove", { clientY: 500, timeStamp: 1032 });
    expect(parseTranslateY(panel.style.transform)).toBeCloseTo(400, 3);
    expect(Number.parseFloat(scrim.style.opacity)).toBeCloseTo(0, 3);
  });

  it("applies rubber-band resistance upward and keeps scrim opacity at 1", () => {
    const { panel, grip, scrim } = setupSheet({ height: 400 });

    dispatchPointer(grip, "pointerdown", { clientY: 200, timeStamp: 1000 });
    dispatchPointer(grip, "pointermove", { clientY: 100, timeStamp: 1016 });

    const offset = parseTranslateY(panel.style.transform);
    expect(offset).toBeLessThan(0);
    expect(Math.abs(offset)).toBeLessThan(100);
    expect(Number.parseFloat(scrim.style.opacity)).toBe(1);
  });

  it("dismisses on a fast downward flick below threshold, and snaps back after a pause over 60ms", () => {
    const fast = setupSheet({ height: 400 });
    dispatchPointer(fast.grip, "pointerdown", { clientY: 100, timeStamp: 1000 });
    dispatchPointer(fast.grip, "pointermove", { clientY: 150, timeStamp: 1020 });
    // Release right away: 50px in 20ms (2500 px/s) projects well past the 160px threshold.
    dispatchPointer(fast.grip, "pointerup", { clientY: 150, timeStamp: 1025 });

    expect(fast.panelAnim.created).toHaveLength(1);
    const fastKeyframes = fast.panelAnim.created[0].keyframes as Keyframe[];
    expect(parseTranslateY(String(fastKeyframes[fastKeyframes.length - 1].transform))).toBe(400);
    expect(fast.scrimAnim.created).toHaveLength(1);
    expect(fast.scrimAnim.created[0].keyframes).toEqual({ opacity: [0.875, 0] });

    act(() => {
      fast.panelAnim.created[0].finish();
    });
    expect(fast.onDismiss).toHaveBeenCalledTimes(1);

    const paused = setupSheet({ height: 400 });
    dispatchPointer(paused.grip, "pointerdown", { clientY: 100, timeStamp: 1000 });
    dispatchPointer(paused.grip, "pointermove", { clientY: 150, timeStamp: 1020 });
    // Pause 80ms before lifting so velocity drops to 0 and the sheet settles back.
    dispatchPointer(paused.grip, "pointerup", { clientY: 150, timeStamp: 1100 });

    expect(paused.panelAnim.created).toHaveLength(1);
    const settleKeyframes = paused.panelAnim.created[0].keyframes as Keyframe[];
    expect(parseTranslateY(String(settleKeyframes[settleKeyframes.length - 1].transform))).toBe(0);
    expect(paused.scrimAnim.created).toHaveLength(1);
    expect(paused.scrimAnim.created[0].keyframes).toEqual({ opacity: [0.875, 1] });

    act(() => {
      paused.panelAnim.created[0].finish();
      paused.scrimAnim.created[0].finish();
    });
    expect(paused.onDismiss).not.toHaveBeenCalled();
    expect(paused.panel.style.transform).toBe("");
    expect(paused.scrim.style.opacity).toBe("");
  });

  it("programmatic dismiss reads live transform offset and respects reduced motion", () => {
    const animated = setupSheet({ height: 400 });
    const cancelEntrance = vi.fn();
    animated.panel.getAnimations = vi.fn(() => [{ cancel: cancelEntrance } as unknown as Animation]);
    animated.panel.style.transform = "translate3d(0, 120px, 0)";
    animated.scrim.style.opacity = "0.7";

    animated.dismiss();

    expect(cancelEntrance).toHaveBeenCalledTimes(1);
    expect(animated.panelAnim.created).toHaveLength(1);
    const keyframes = animated.panelAnim.created[0].keyframes as Keyframe[];
    expect(parseTranslateY(String(keyframes[0].transform))).toBeCloseTo(120, 3);
    expect(animated.scrimAnim.created[0].keyframes).toEqual({ opacity: [0.7, 0] });

    act(() => {
      animated.panelAnim.created[0].finish();
    });
    expect(animated.onDismiss).toHaveBeenCalledTimes(1);

    mockReducedMotion(true);
    const reduced = setupSheet({ height: 400 });
    reduced.panel.style.transform = "translate3d(0, 90px, 0)";
    reduced.dismiss();
    expect(reduced.panelAnim.created).toHaveLength(0);
    expect(reduced.onDismiss).toHaveBeenCalledTimes(1);
  });

  it("pulls down from scrollRef only when scrollTop is 0 and engages without jumping", () => {
    const { panel, scroll, row } = setupSheet({ height: 400 });

    Object.defineProperty(scroll, "scrollTop", { value: 24, writable: true, configurable: true });
    dispatchPointer(row, "pointerdown", { clientX: 50, clientY: 100, timeStamp: 1000 });
    dispatchPointer(row, "pointermove", { clientX: 50, clientY: 140, timeStamp: 1016 });
    expect(panel.style.transform).toBe("");

    dispatchPointer(row, "pointerup", { clientX: 50, clientY: 140, timeStamp: 1032 });

    Object.defineProperty(scroll, "scrollTop", { value: 0, writable: true, configurable: true });
    dispatchPointer(row, "pointerdown", { clientX: 50, clientY: 100, timeStamp: 1040 });
    // Small movement stays below the 8px engagement threshold.
    dispatchPointer(row, "pointermove", { clientX: 50, clientY: 106, timeStamp: 1048 });
    expect(panel.style.transform).toBe("");

    // Crossing the threshold engages at 0px offset with no jump.
    dispatchPointer(row, "pointermove", { clientX: 50, clientY: 112, timeStamp: 1056 });
    expect(parseTranslateY(panel.style.transform)).toBe(0);

    // Subsequent movement tracks 1:1 from the engagement point.
    dispatchPointer(row, "pointermove", { clientX: 50, clientY: 162, timeStamp: 1072 });
    expect(parseTranslateY(panel.style.transform)).toBeCloseTo(50, 3);
  });
});

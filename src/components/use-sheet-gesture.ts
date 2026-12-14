"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

import { project, rubberband, springPath } from "@/lib/fluid";

/**
 * Drag, flick and dismiss for a bottom sheet.
 *
 * The sheet follows the finger 1:1 from where it was grabbed. On release it
 * projects where the flick was heading and either leaves or settles back, with
 * the finger's own speed as the spring's starting velocity so there is no seam
 * between dragging and animating. Grabbing it mid-flight starts from the live
 * on-screen position, so a closing sheet can be caught and pulled back.
 */

const RESPONSE_SETTLE = 0.4;
const RESPONSE_LEAVE = 0.3;
const FLICK_DECELERATION = 0.99;
/** Samples older than this stop describing what the finger is doing now. */
const VELOCITY_WINDOW_MS = 100;
/** How far past the screen edge the leaving spring aims, so it exits at speed. */
const EXIT_OVERSHOOT = 80;

interface Sample {
  time: number;
  y: number;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** The sheet's on-screen offset right now, mid-animation included. */
function liveOffset(element: HTMLElement): number {
  const transform = getComputedStyle(element).transform;
  if (!transform || transform === "none") return 0;
  try {
    return new DOMMatrix(transform).m42;
  } catch {
    return 0;
  }
}

export function useSheetGesture({
  panelRef,
  onDismiss,
}: {
  panelRef: RefObject<HTMLElement | null>;
  /** Called once the sheet has left the screen. */
  onDismiss: () => void;
}) {
  const drag = useRef<{
    pointerId: number;
    startY: number;
    startOffset: number;
    offset: number;
    panelHeight: number;
    samples: Sample[];
  } | null>(null);
  const running = useRef<Animation | null>(null);
  const dismissing = useRef(false);

  useEffect(() => () => {
    running.current?.cancel();
    running.current = null;
  }, []);

  function animateTo(
    from: number,
    to: number,
    velocity: number,
    options: { response: number; stopAt?: number; releaseOnFinish?: boolean },
    done: () => void,
  ) {
    const panel = panelRef.current;
    if (!panel || typeof panel.animate !== "function" || prefersReducedMotion()) {
      done();
      return;
    }

    const { releaseOnFinish, ...spring } = options;
    const { values, duration } = springPath({ from, to, velocity, ...spring });
    running.current?.cancel();
    panel.style.willChange = "transform";
    const animation = panel.animate(
      values.map((y) => ({ transform: `translate3d(0, ${y}px, 0)` })),
      { duration, easing: "linear", fill: "forwards" },
    );
    running.current = animation;
    animation.onfinish = () => {
      // A newer grab replaced this animation, so its ending is no longer ours to act on.
      if (running.current !== animation) return;
      running.current = null;
      panel.style.willChange = "";
      done();
      // A settled sheet is back at rest, so the held end frame is no longer needed.
      if (releaseOnFinish) animation.cancel();
    };
  }

  function settle(from: number, velocity: number) {
    animateTo(from, 0, velocity, { response: RESPONSE_SETTLE, releaseOnFinish: true }, () => {
      const panel = panelRef.current;
      if (panel) {
        panel.style.transform = "";
        panel.style.willChange = "";
      }
    });
  }

  function leave(from: number, velocity: number) {
    const panel = panelRef.current;
    if (!panel || dismissing.current) return;
    dismissing.current = true;

    const height = panel.offsetHeight;
    let scrim: Animation | undefined;
    try {
      // The scrim fades with the sheet so the page does not pop back at the end.
      scrim = panel.closest("dialog")?.animate?.(
        { opacity: [1, 0] },
        { duration: 240, easing: "ease-out", fill: "forwards", pseudoElement: "::backdrop" },
      );
    } catch {
      // No ::backdrop animation support: the scrim simply goes with the dialog.
    }

    animateTo(from, height + EXIT_OVERSHOOT, Math.max(velocity, 0), { response: RESPONSE_LEAVE, stopAt: height }, () => {
      dismissing.current = false;
      // The dialog element is reused on the next open, so a held-open fade would dim that scrim too.
      scrim?.cancel();
      onDismiss();
    });
  }

  /** Close with the same motion as a flick, for taps, Escape and the scrim. */
  function dismiss() {
    leave(0, 0);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    const panel = panelRef.current;
    if (!panel || event.button !== 0) return;
    // Buttons and fields in the header keep their own taps.
    if ((event.target as Element).closest("button, a, input, select, textarea")) return;

    // Start from the presentation value, never the target: catching a sheet
    // that is closing must not make it jump.
    const offset = liveOffset(panel);
    // Measure once on grab so pointermove never forces layout while dragging.
    const panelHeight = panel.offsetHeight;
    running.current?.cancel();
    running.current = null;
    // The entrance is a CSS animation, which would outrank the inline transform while it runs.
    panel.getAnimations?.().forEach((animation) => animation.cancel());
    dismissing.current = false;
    panel.style.willChange = "transform";
    panel.style.transform = `translate3d(0, ${offset}px, 0)`;

    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startOffset: offset,
      offset,
      panelHeight,
      samples: [{ time: event.timeStamp, y: event.clientY }],
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const state = drag.current;
    const panel = panelRef.current;
    if (!state || !panel || event.pointerId !== state.pointerId) return;

    const raw = state.startOffset + (event.clientY - state.startY);
    // Down is free. Up past the resting position resists, like pulling a rubber band.
    const offset = raw >= 0 ? raw : rubberband(raw, state.panelHeight);
    state.offset = offset;
    panel.style.transform = `translate3d(0, ${offset}px, 0)`;

    state.samples.push({ time: event.timeStamp, y: event.clientY });
    while (state.samples.length > 2 && event.timeStamp - state.samples[0].time > VELOCITY_WINDOW_MS) {
      state.samples.shift();
    }
  }

  function release(event: ReactPointerEvent<HTMLElement>, cancelled: boolean) {
    const state = drag.current;
    const panel = panelRef.current;
    if (!state || !panel || event.pointerId !== state.pointerId) return;
    drag.current = null;

    const first = state.samples[0];
    const last = state.samples[state.samples.length - 1];
    const elapsed = last.time - first.time;
    const velocity = cancelled || elapsed <= 0 ? 0 : ((last.y - first.y) / elapsed) * 1000;

    // Decide from where the flick was heading, not from where it let go.
    const projected = state.offset + project(velocity, FLICK_DECELERATION);
    const threshold = Math.min(state.panelHeight * 0.4, 160);

    if (projected > threshold) leave(state.offset, velocity);
    else settle(state.offset, velocity);
  }

  return {
    dismiss,
    gripProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => release(event, false),
      onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => release(event, true),
    },
  };
}

"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

import { project, rubberband, springPath } from "@/lib/fluid";

/**
 * Drag, flick and dismiss for a bottom sheet.
 *
 * The sheet follows the finger 1:1 from where it was grabbed, with scrim
 * opacity linked to drag progress. On release it projects where the flick was
 * heading and either leaves or settles back, carrying the finger's speed as the
 * spring's starting velocity so there is no seam between dragging and
 * animating. Grabbing it mid-flight starts from the live on-screen position,
 * so a closing sheet can be caught and pulled back.
 */

const RESPONSE_SETTLE = 0.36;
const RESPONSE_LEAVE = 0.28;
const DAMPING_SETTLE_REST = 1;
const DAMPING_SETTLE_MOMENTUM = 0.88;
const MOMENTUM_VELOCITY_THRESHOLD = 350;
const MOMENTUM_OVERSHOOT_THRESHOLD = -12;
const FLICK_DECELERATION = 0.99;
/** Samples older than this stop describing what the finger is doing now. */
const VELOCITY_WINDOW_MS = 80;
/** A finger resting past this long before lifting has stopped, not flicked. */
const RELEASE_PAUSE_MS = 60;
/** Downward travel inside the list before committing to a sheet drag. */
const LIST_DRAG_THRESHOLD_PX = 8;
/** Vertical movement must beat horizontal drift by this factor to claim drag. */
const LIST_DRAG_AXIS_RATIO = 1.2;
/** How far past the screen edge the leaving spring aims, so it exits at speed. */
const EXIT_OVERSHOOT = 80;

interface Sample {
  time: number;
  y: number;
}

type DragOwner = "grip" | "panel";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function scrimOpacityFor(offset: number, panelHeight: number): number {
  return Math.max(0, Math.min(1, 1 - Math.max(offset, 0) / Math.max(panelHeight, 1)));
}

function liveOpacity(element: HTMLElement): number {
  const raw = Number.parseFloat(getComputedStyle(element).opacity);
  return Number.isFinite(raw) ? raw : 1;
}

/** The sheet's on-screen offset right now, mid-animation included. */
function liveOffset(element: HTMLElement): number {
  const transform = getComputedStyle(element).transform;
  if (!transform || transform === "none") return 0;
  if (typeof DOMMatrix === "function") {
    try {
      return new DOMMatrix(transform).m42;
    } catch {
      // Fall back to string parsing for values DOMMatrix cannot consume.
    }
  }
  const translate3d = transform.match(/translate3d\(\s*[^,]+,\s*(-?[\d.]+)px/);
  if (translate3d) return Number.parseFloat(translate3d[1]);
  const translateY = transform.match(/translateY\(\s*(-?[\d.]+)px/);
  if (translateY) return Number.parseFloat(translateY[1]);
  const matrix3d = transform.match(/matrix3d\(([^)]+)\)/);
  if (matrix3d) {
    const parts = matrix3d[1].split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 16 && Number.isFinite(parts[13])) return parts[13];
  }
  const matrix = transform.match(/matrix\(([^)]+)\)/);
  if (matrix) {
    const parts = matrix[1].split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 6 && Number.isFinite(parts[5])) return parts[5];
  }
  return 0;
}

function applyScrimOpacity(element: HTMLElement | null | undefined, value: string): void {
  if (element) element.style.opacity = value;
}

export function useSheetGesture({
  panelRef,
  scrimRef,
  scrollRef,
  onDismiss,
}: {
  panelRef: RefObject<HTMLElement | null>;
  scrimRef?: RefObject<HTMLElement | null>;
  scrollRef?: RefObject<HTMLElement | null>;
  /** Called once the sheet has left the screen. */
  onDismiss: () => void;
}) {
  const drag = useRef<{
    owner: DragOwner;
    pointerId: number;
    startY: number;
    startOffset: number;
    offset: number;
    panelHeight: number;
    samples: Sample[];
  } | null>(null);
  const pending = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    insideScroller: boolean;
  } | null>(null);
  const running = useRef<Animation | null>(null);
  const scrimRunning = useRef<Animation | null>(null);
  const dismissing = useRef(false);

  useEffect(() => () => {
    running.current?.cancel();
    running.current = null;
    scrimRunning.current?.cancel();
    scrimRunning.current = null;
  }, []);

  function animateTo(
    from: number,
    to: number,
    velocity: number,
    options: { response: number; dampingRatio?: number; stopAt?: number; releaseOnFinish?: boolean },
    done: () => void,
    onStart?: (duration: number) => void,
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
    onStart?.(duration);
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

  function animateScrim(from: number, to: number, duration: number, releaseOnFinish: boolean) {
    const scrim = scrimRef?.current;
    if (!scrim || typeof scrim.animate !== "function" || prefersReducedMotion()) return;
    scrimRunning.current?.cancel();
    scrim.getAnimations?.().forEach((animation) => animation.cancel());
    const animation = scrim.animate(
      { opacity: [from, to] },
      { duration, easing: "ease-out", fill: "forwards" },
    );
    scrimRunning.current = animation;
    animation.onfinish = () => {
      if (scrimRunning.current !== animation) return;
      scrimRunning.current = null;
      if (releaseOnFinish) {
        scrim.style.opacity = "";
        animation.cancel();
      }
    };
  }

  function settle(from: number, velocity: number) {
    const scrim = scrimRef?.current;
    const scrimFrom = scrim ? liveOpacity(scrim) : 1;
    // Allow a subtle physical settle when releasing with momentum or rebounding past the top edge.
    const hasMomentum = Math.abs(velocity) > MOMENTUM_VELOCITY_THRESHOLD || from < MOMENTUM_OVERSHOOT_THRESHOLD;
    const dampingRatio = hasMomentum ? DAMPING_SETTLE_MOMENTUM : DAMPING_SETTLE_REST;

    animateTo(
      from,
      0,
      velocity,
      { response: RESPONSE_SETTLE, dampingRatio, releaseOnFinish: true },
      () => {
        const panel = panelRef.current;
        if (panel) {
          panel.style.transform = "";
          panel.style.willChange = "";
        }
        if (scrim) {
          scrim.style.opacity = "";
        }
      },
      (duration) => {
        animateScrim(scrimFrom, 1, duration, true);
      },
    );
  }

  function leave(from: number, velocity: number) {
    const panel = panelRef.current;
    if (!panel || dismissing.current) return;
    dismissing.current = true;

    const height = panel.offsetHeight;
    const scrim = scrimRef?.current;
    // Read before cancelling in-flight animations so closing mid-drag never flashes back to opaque.
    const scrimFrom = scrim ? liveOpacity(scrim) : 1;
    let backdrop: Animation | undefined;

    animateTo(
      from,
      height + EXIT_OVERSHOOT,
      Math.max(velocity, 0),
      { response: RESPONSE_LEAVE, dampingRatio: 1, stopAt: height },
      () => {
        dismissing.current = false;
        scrimRunning.current?.cancel();
        scrimRunning.current = null;
        // The dialog element is reused on the next open, so a held-open fade would dim that scrim too.
        backdrop?.cancel();
        onDismiss();
      },
      (duration) => {
        if (scrim) {
          animateScrim(scrimFrom, 0, duration, false);
          return;
        }
        try {
          // Fall back to the native ::backdrop when no dedicated scrim element is provided.
          backdrop = panel.closest("dialog")?.animate?.(
            { opacity: [1, 0] },
            { duration, easing: "ease-out", fill: "forwards", pseudoElement: "::backdrop" },
          );
        } catch {
          // No ::backdrop animation support: the scrim simply goes with the dialog.
        }
      },
    );
  }

  /** Close with the same motion as a flick, for taps, Escape and the scrim. */
  function dismiss() {
    const panel = panelRef.current;
    if (!panel || dismissing.current) return;
    // Read live offset before cancelling entrance animations so closing mid-flight never jumps.
    const offset = liveOffset(panel);
    panel.getAnimations?.().forEach((animation) => animation.cancel());
    leave(offset, 0);
  }

  function beginDrag(
    panel: HTMLElement,
    captureElement: HTMLElement,
    pointerId: number,
    clientY: number,
    timeStamp: number,
    owner: DragOwner,
  ) {
    // Start from the presentation value, never the target: catching a sheet
    // that is closing must not make it jump.
    const offset = liveOffset(panel);
    // Measure once on grab so pointermove never forces layout while dragging.
    const panelHeight = panel.offsetHeight;
    running.current?.cancel();
    running.current = null;
    scrimRunning.current?.cancel();
    scrimRunning.current = null;
    // The entrance is a CSS animation, which would outrank the inline transform while it runs.
    panel.getAnimations?.().forEach((animation) => animation.cancel());
    const scrim = scrimRef?.current;
    scrim?.getAnimations?.().forEach((animation) => animation.cancel());
    dismissing.current = false;
    panel.style.willChange = "transform";
    panel.style.transform = `translate3d(0, ${offset}px, 0)`;
    if (scrim) applyScrimOpacity(scrim, String(scrimOpacityFor(offset, panelHeight)));

    captureElement.setPointerCapture?.(pointerId);
    drag.current = {
      owner,
      pointerId,
      startY: clientY,
      startOffset: offset,
      offset,
      panelHeight,
      samples: [{ time: timeStamp, y: clientY }],
    };
  }

  function moveDrag(event: ReactPointerEvent<HTMLElement>, owner: DragOwner) {
    const state = drag.current;
    const panel = panelRef.current;
    if (!state || !panel || state.owner !== owner || event.pointerId !== state.pointerId) return;

    const raw = state.startOffset + (event.clientY - state.startY);
    // Down is free. Up past the resting position resists, like pulling a rubber band.
    const offset = raw >= 0 ? raw : rubberband(raw, state.panelHeight);
    state.offset = offset;
    panel.style.transform = `translate3d(0, ${offset}px, 0)`;
    applyScrimOpacity(scrimRef?.current, String(scrimOpacityFor(offset, state.panelHeight)));

    state.samples.push({ time: event.timeStamp, y: event.clientY });
    while (state.samples.length > 2 && event.timeStamp - state.samples[0].time > VELOCITY_WINDOW_MS) {
      state.samples.shift();
    }
  }

  function release(event: ReactPointerEvent<HTMLElement>, cancelled: boolean, owner: DragOwner) {
    if (owner === "panel" && pending.current?.pointerId === event.pointerId) {
      pending.current = null;
    }
    const state = drag.current;
    const panel = panelRef.current;
    if (!state || !panel || state.owner !== owner || event.pointerId !== state.pointerId) return;
    drag.current = null;

    const first = state.samples[0];
    const last = state.samples[state.samples.length - 1];
    const elapsed = last.time - first.time;
    const paused = event.timeStamp - last.time > RELEASE_PAUSE_MS;
    const velocity = cancelled || paused || elapsed <= 0 ? 0 : ((last.y - first.y) / elapsed) * 1000;

    // Decide from where the flick was heading, not from where it let go.
    const projected = state.offset + project(velocity, FLICK_DECELERATION);
    const threshold = Math.min(state.panelHeight * 0.4, 160);

    if (projected > threshold) leave(state.offset, velocity);
    else settle(state.offset, velocity);
  }

  function onGripPointerDown(event: ReactPointerEvent<HTMLElement>) {
    const panel = panelRef.current;
    if (!panel || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    // Buttons and fields in the header keep their own taps.
    if (target?.closest("button, a, input, select, textarea")) return;

    pending.current = null;
    beginDrag(panel, event.currentTarget, event.pointerId, event.clientY, event.timeStamp, "grip");
  }

  function onPanelPointerDown(event: ReactPointerEvent<HTMLElement>) {
    const panel = panelRef.current;
    if (!panel || event.button !== 0) return;
    // Events originating in the grip are already claimed while bubbling.
    if (drag.current?.pointerId === event.pointerId || pending.current?.pointerId === event.pointerId) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest("input, select, textarea")) return;

    const scroller = scrollRef?.current ?? null;
    const insideScroller = Boolean(scroller && scroller.contains(target));
    if (insideScroller) {
      if (scroller && scroller.scrollTop > 0) return;
    } else if (target.closest("button, a")) {
      return;
    }

    // Wait for a deliberate downward pull before capturing so taps and scrolling stay intact.
    pending.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      insideScroller,
    };
  }

  function onPanelPointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (drag.current) {
      moveDrag(event, "panel");
      return;
    }
    const watch = pending.current;
    const panel = panelRef.current;
    if (!watch || !panel || event.pointerId !== watch.pointerId) return;

    if (watch.insideScroller && scrollRef?.current && scrollRef.current.scrollTop > 0) {
      pending.current = null;
      return;
    }

    const dx = event.clientX - watch.startX;
    const dy = event.clientY - watch.startY;
    if (dy < -LIST_DRAG_THRESHOLD_PX) {
      pending.current = null;
      return;
    }
    if (Math.abs(dx) > LIST_DRAG_THRESHOLD_PX && Math.abs(dy) <= Math.abs(dx) * LIST_DRAG_AXIS_RATIO) {
      pending.current = null;
      return;
    }
    if (dy > LIST_DRAG_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx) * LIST_DRAG_AXIS_RATIO) {
      pending.current = null;
      // Reset startY at engagement so the sheet tracks from here with zero threshold jump.
      beginDrag(panel, event.currentTarget, event.pointerId, event.clientY, event.timeStamp, "panel");
    }
  }

  return {
    dismiss,
    gripProps: {
      onPointerDown: onGripPointerDown,
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => moveDrag(event, "grip"),
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => release(event, false, "grip"),
      onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => release(event, true, "grip"),
    },
    panelProps: {
      onPointerDown: onPanelPointerDown,
      onPointerMove: onPanelPointerMove,
      onPointerUp: (event: ReactPointerEvent<HTMLElement>) => release(event, false, "panel"),
      onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => release(event, true, "panel"),
    },
  };
}

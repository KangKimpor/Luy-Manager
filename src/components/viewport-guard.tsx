"use client";

import { useEffect } from "react";

/**
 * Blocks pinch-to-zoom on iOS Safari and desktop trackpads.
 *
 * iOS Safari ignores `user-scalable=no` since iOS 10, so gesture events are
 * intercepted directly instead of registering non-passive touch listeners
 * that would block main-thread scrolling.
 */
export function ViewportGuard() {
  useEffect(() => {
    const preventGesture = (event: Event) => {
      event.preventDefault();
    };
    const preventWheelZoom = (event: WheelEvent) => {
      // Browsers represent trackpad pinch gestures as ctrl-modified wheel events.
      if (event.ctrlKey) event.preventDefault();
    };

    const options: AddEventListenerOptions = { passive: false };
    document.addEventListener("gesturestart", preventGesture, options);
    document.addEventListener("gesturechange", preventGesture, options);
    document.addEventListener("gestureend", preventGesture, options);
    document.addEventListener("wheel", preventWheelZoom, options);

    return () => {
      document.removeEventListener("gesturestart", preventGesture);
      document.removeEventListener("gesturechange", preventGesture);
      document.removeEventListener("gestureend", preventGesture);
      document.removeEventListener("wheel", preventWheelZoom);
    };
  }, []);

  return null;
}

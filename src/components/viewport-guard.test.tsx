import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ViewportGuard } from "./viewport-guard";

describe("ViewportGuard", () => {
  it.each(["gesturestart", "gesturechange", "gestureend"])(
    "prevents %s while mounted and stops after unmount",
    (type) => {
      const { unmount } = render(<ViewportGuard />);

      const activeEvent = new Event(type, { cancelable: true });
      document.dispatchEvent(activeEvent);
      expect(activeEvent.defaultPrevented).toBe(true);

      unmount();

      const afterUnmountEvent = new Event(type, { cancelable: true });
      document.dispatchEvent(afterUnmountEvent);
      expect(afterUnmountEvent.defaultPrevented).toBe(false);
    },
  );

  it("prevents ctrl+wheel zoom without blocking normal scrolling", () => {
    const { unmount } = render(<ViewportGuard />);

    const pinchWheel = new WheelEvent("wheel", { cancelable: true, ctrlKey: true });
    document.dispatchEvent(pinchWheel);
    expect(pinchWheel.defaultPrevented).toBe(true);

    const scrollWheel = new WheelEvent("wheel", { cancelable: true, ctrlKey: false });
    document.dispatchEvent(scrollWheel);
    expect(scrollWheel.defaultPrevented).toBe(false);

    unmount();

    const afterUnmountWheel = new WheelEvent("wheel", { cancelable: true, ctrlKey: true });
    document.dispatchEvent(afterUnmountWheel);
    expect(afterUnmountWheel.defaultPrevented).toBe(false);
  });
});

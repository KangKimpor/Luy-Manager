import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
const router = { refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { ServiceWorkerRegistration } from "./service-worker";

describe("Safari foreground freshness", () => {
  beforeEach(() => {
    refresh.mockClear();
    window.history.replaceState({}, "", "/");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  it.each(["/", "/reports/overall"])("refreshes overview data after a restored Safari page on %s", (path) => {
    window.history.replaceState({}, "", path);
    render(<ServiceWorkerRegistration />);
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("coalesces foreground and reconnect signals into one refresh", () => {
    render(<ServiceWorkerRegistration />);
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    fireEvent.online(window);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each(["/add", "/accounts/new", "/transactions/id/edit", "/settings", "/login"])("preserves drafts on %s", (path) => {
    window.history.replaceState({}, "", path);
    render(<ServiceWorkerRegistration />);
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    fireEvent.online(window);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("preserves a focused search field on an overview screen", () => {
    const { getByRole } = render(<><input aria-label="Search" /><ServiceWorkerRegistration /></>);
    getByRole("textbox").focus();
    fireEvent.online(window);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not request data while offline or hidden", () => {
    render(<ServiceWorkerRegistration />);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    fireEvent.online(window);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("deferred production service worker registration", () => {
  const originalEnv = process.env.NODE_ENV;
  const originalIdle = window.requestIdleCallback;
  const originalCancelIdle = window.cancelIdleCallback;

  afterEach(() => {
    vi.stubEnv("NODE_ENV", originalEnv ?? "test");
    window.requestIdleCallback = originalIdle;
    window.cancelIdleCallback = originalCancelIdle;
    vi.restoreAllMocks();
  });

  it("defers registration until idle so it never competes with first paint", () => {
    vi.stubEnv("NODE_ENV", "production");
    const register = vi.fn().mockResolvedValue({ update: vi.fn().mockResolvedValue(undefined) });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { register } });
    Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });

    const requestIdle = vi.fn<typeof window.requestIdleCallback>(() => 7);
    const cancelIdle = vi.fn<typeof window.cancelIdleCallback>();
    window.requestIdleCallback = requestIdle;
    window.cancelIdleCallback = cancelIdle;

    const { unmount } = render(<ServiceWorkerRegistration />);
    expect(register).not.toHaveBeenCalled();
    expect(requestIdle).toHaveBeenCalledOnce();
    const queued = requestIdle.mock.calls[0][0];
    queued({ didTimeout: false, timeRemaining: () => 50 });
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
    unmount();
    expect(cancelIdle).toHaveBeenCalledWith(7);
  });
});

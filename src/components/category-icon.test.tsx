import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { APP_ICON_KEYS, AppIcon, Clipboard, ExpenseList } from "./app-icon";
import { CategoryIcon } from "./category-icon";
import type { Category } from "@/lib/domain/types";
import { DEMO_CATEGORIES } from "@/lib/demo-data";

it("inlines valid, mask-free SVG artwork for every registered icon with zero network masks", () => {
  for (const name of APP_ICON_KEYS) {
    const { container, unmount } = render(<AppIcon name={name} />);
    const svg = container.firstElementChild;
    expect(svg?.tagName.toLowerCase(), name).toBe("svg");
    expect(svg?.getAttribute("data-icon"), name).toBe(name);
    expect(svg?.getAttribute("style") ?? "", name).not.toContain("mask-image");
    expect(svg?.querySelector("path, rect, circle, ellipse, line, polyline, polygon"), name).not.toBeNull();
    // No duplicate-ID hazards when the same icon appears multiple times on a screen.
    expect(svg?.querySelector("[id]"), name).toBeNull();
    unmount();
  }
});

it("inlines ExpenseList and Clipboard without external mask-image requests", () => {
  const { container, rerender } = render(<ExpenseList size={20} />);
  expect(container.firstElementChild?.tagName.toLowerCase()).toBe("svg");
  expect(container.firstElementChild?.getAttribute("data-icon")).toBe("expense-list");
  expect(container.firstElementChild?.querySelector("path")).not.toBeNull();
  expect(container.firstElementChild?.getAttribute("style") ?? "").not.toContain("mask-image");

  rerender(<Clipboard size={20} />);
  expect(container.firstElementChild?.tagName.toLowerCase()).toBe("svg");
  expect(container.firstElementChild?.getAttribute("data-icon")).toBe("clipboard");
});

it("renders the supplied category icons instead of their stand-ins", () => {
  const expected = { Pets: "pets", Charity: "charity", Betting: "betting", "Petty Cash": "petty-cash", "Tournament Prize": "tournament-prize" };
  for (const [name, key] of Object.entries(expected)) {
    const { container, unmount } = render(<CategoryIcon category={DEMO_CATEGORIES.find(category => category.name === name)} />);
    expect(container.firstElementChild?.getAttribute("data-icon")).toBe(key);
    unmount();
  }
});

it("uses a local semantic icon for an emoji and a safe fallback for unknown keys", () => {
  const category: Category = { id: "1", userId: "owner", name: "Coffee", icon: "\u2615", color: null,
    parentId: null, appliesTo: ["expense"], isSystem: true, sortOrder: 0 };
  const { container, rerender } = render(<CategoryIcon category={category} />);
  expect(container.firstElementChild?.getAttribute("data-icon")).toBe("drink");
  expect(container.textContent).toBe("");
  rerender(<CategoryIcon icon="unknown/asset" />);
  expect(container.firstElementChild?.getAttribute("data-icon")).toBe("widget");
  rerender(<AppIcon name="send" aria-label="Added via Telegram" />);
  expect(screen.getByRole("img", { name: "Added via Telegram" })).toBeTruthy();
});

it("draws common custom categories with their own icon instead of the generic grid", () => {
  const base: Category = { id: "1", userId: "owner", name: "", icon: null, color: null,
    parentId: null, appliesTo: ["expense"], isSystem: false, sortOrder: 0 };
  const expected = { Game: "gamepad", Internet: "wifi", Selfcare: "pipette", "Social Life": "chat-smile", Subscription: "refresh", Trading: "candlestick" };
  for (const [name, key] of Object.entries(expected)) {
    const { container, unmount } = render(<CategoryIcon category={{ ...base, name }} />);
    expect(container.firstElementChild?.getAttribute("data-icon")).toBe(key);
    unmount();
  }
});

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

const { mockPathname } = vi.hoisted(() => ({ mockPathname: vi.fn(() => "/") }));
vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname(),
}));
vi.mock("./app-link", () => ({
  AppLink: ({
    children,
    prefetch: _prefetch,
    onClick,
    ...props
  }: React.ComponentProps<"a"> & { prefetch?: boolean | null }) => {
    void _prefetch;
    return (
      <a
        {...props}
        onClick={(event) => {
          onClick?.(event);
          event.preventDefault();
        }}
      >
        {children}
      </a>
    );
  },
}));

import { BottomNav } from "./bottom-nav";

beforeEach(() => {
  mockPathname.mockReturnValue("/");
});

test("renders on main and non-form routes", () => {
  for (const path of ["/", "/transactions", "/budgets", "/reports", "/reports/overall", "/accounts", "/settings"]) {
    mockPathname.mockReturnValue(path);
    const { unmount } = render(<BottomNav />);
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add transaction" })).toHaveAttribute("href", "/add");
    unmount();
  }
});

test("moves the active tab indicator immediately on click and settles on arrival", () => {
  mockPathname.mockReturnValue("/");
  const { rerender } = render(<BottomNav />);
  const home = screen.getByRole("link", { name: "Home" });
  const activity = screen.getByRole("link", { name: "Activity" });
  expect(home).toHaveAttribute("aria-current", "page");
  expect(activity).not.toHaveAttribute("aria-current");

  fireEvent.click(activity);
  expect(activity).toHaveAttribute("aria-current", "page");
  expect(activity).toHaveAttribute("data-pending", "true");
  expect(home).not.toHaveAttribute("aria-current");

  mockPathname.mockReturnValue("/transactions");
  rerender(<BottomNav />);
  expect(activity).toHaveAttribute("aria-current", "page");
  expect(activity).not.toHaveAttribute("data-pending");
});

test("hides on /login and every form route", () => {
  for (const path of [
    "/login",
    "/add",
    "/transactions/tx-1/edit",
    "/accounts/new",
    "/accounts/acc-1/edit",
    "/budgets/new",
  ]) {
    mockPathname.mockReturnValue(path);
    const { container, unmount } = render(<BottomNav />);
    expect(container).toBeEmptyDOMElement();
    unmount();
  }
});

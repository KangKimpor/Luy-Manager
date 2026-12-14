import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

const { mockPathname } = vi.hoisted(() => ({ mockPathname: vi.fn(() => "/") }));
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname() }));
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
import { Sidebar } from "./sidebar";

beforeEach(() => {
  mockPathname.mockReturnValue("/");
});

test("retains every desktop destination and add action without the blurb", () => {
  render(<Sidebar />);
  for (const label of ["Home", "Activity", "Accounts", "Budgets", "Insights", "Settings", "Add transaction"]) {
    expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
  }
  expect(screen.queryByText("A little clearer.")).not.toBeInTheDocument();
});

test("highlights clicked destination immediately before route arrival", () => {
  const { rerender } = render(<Sidebar />);
  const home = screen.getByRole("link", { name: "Home" });
  const budgets = screen.getByRole("link", { name: "Budgets" });
  expect(home).toHaveAttribute("aria-current", "page");

  fireEvent.click(budgets);
  expect(budgets).toHaveAttribute("aria-current", "page");
  expect(budgets).toHaveAttribute("data-pending", "true");
  expect(home).not.toHaveAttribute("aria-current");

  mockPathname.mockReturnValue("/budgets");
  rerender(<Sidebar />);
  expect(budgets).toHaveAttribute("aria-current", "page");
  expect(budgets).not.toHaveAttribute("data-pending");
});

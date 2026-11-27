import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { TransactionFilters } from "./transaction-filters";
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

test("search and filters retain calendar selection for back navigation", () => {
  render(<TransactionFilters accounts={[]} categories={[]} month="2026-10" selected={{ view: "calendar", day: "2026-10-10", account: "aba" }} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Fuel" } });
  fireEvent.submit(screen.getByRole("search"));
  expect(push).toHaveBeenLastCalledWith("/transactions?view=calendar&month=2026-10&day=2026-10-10&account=aba&q=Fuel");
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by category" }), { target: { value: "none" } });
  expect(push.mock.lastCall?.[0]).toContain("category=none");
});

test("search runs after a pause in typing and replaces the URL instead of stacking history", () => {
  vi.useFakeTimers();
  try {
    replace.mockReset();
    render(<TransactionFilters accounts={[]} categories={[]} month="2026-10" selected={{}} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Cof" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Coffee" } });
    expect(replace).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.lastCall?.[0]).toContain("q=Coffee");
  } finally {
    vi.useRealTimers();
  }
});

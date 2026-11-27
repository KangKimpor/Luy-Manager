import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

import { EditTransactionForm } from "./edit-transaction-form";
import { DEMO_ACCOUNTS, DEMO_CATEGORIES, DEMO_TRANSACTIONS } from "@/lib/demo-data";
import type { Transaction } from "@/lib/domain/types";

const updateTransaction = vi.hoisted(() => vi.fn());
const deleteTransaction = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
vi.mock("@/app/actions/transactions", () => ({ updateTransaction, deleteTransaction }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => {
  updateTransaction.mockReset().mockResolvedValue({ ok: true, data: { id: "saved" } });
  deleteTransaction.mockReset().mockResolvedValue({ ok: true, data: undefined });
  router.push.mockReset();
  router.back.mockReset();
});

const transaction: Transaction = { ...DEMO_TRANSACTIONS[0], type: "expense", accountId: "acc-aba-usd", categoryId: "cat-coffee", notes: null, currency: "USD", amount: -500, occurredAt: "2026-10-10T19:15:32.000Z" };

function renderEdit(overrides: Partial<Transaction> = {}) {
  return render(<EditTransactionForm transaction={{ ...transaction, ...overrides }} accounts={DEMO_ACCOUNTS} categories={DEMO_CATEGORIES} />);
}

const key = (name: string) => screen.getByRole("button", { name });

test("editing a bank riel expense preserves both fractional digits", async () => {
  renderEdit({ accountId: "acc-aba-khr", currency: "KHR", amount: -999355 });
  expect(screen.getByLabelText("Amount")).toHaveTextContent("9,993.55");
  fireEvent.click(key("Save changes"));
  await vi.waitFor(() => expect(updateTransaction).toHaveBeenCalledWith(expect.objectContaining({ amount: "9993.55" })));
});

test("the first key replaces the prefilled amount, like retyping a selection", async () => {
  const user = userEvent.setup();
  renderEdit();
  await user.click(key("6"));
  expect(screen.getByLabelText("Amount")).toHaveTextContent("$6.00");
  expect(screen.getByText(/^Was/)).toHaveTextContent("Was $5.00");
  await user.click(key("5"));
  expect(screen.getByLabelText("Amount")).toHaveTextContent("$65.00");
  await user.click(key("Save $65.00"));
  expect(updateTransaction).toHaveBeenCalledWith(expect.objectContaining({ amount: "65", currency: "USD" }));
});

test("backspace on the prefilled amount clears it rather than trimming a digit", async () => {
  const user = userEvent.setup();
  renderEdit();
  await user.click(key("Delete last digit"));
  expect(screen.getByLabelText("Amount")).toHaveTextContent(/^\$$/);
  expect(key("Save changes")).toBeDisabled();
});

test("only accounts in the entry's currency are offered, one tap each", async () => {
  const user = userEvent.setup();
  renderEdit();
  const rail = within(screen.getByRole("group", { name: "Account" }));
  expect(rail.getByRole("button", { name: /^ABA USD/ })).toHaveAttribute("aria-pressed", "true");
  expect(rail.queryByRole("button", { name: /^ABA KHR/ })).toBeNull();
  await user.click(rail.getByRole("button", { name: /^Cash USD/ }));
  await user.click(key("Save changes"));
  expect(updateTransaction).toHaveBeenCalledWith(expect.objectContaining({ accountId: "acc-cash-usd" }));
});

test("changing type keeps a category that still applies and returns to the previous screen", async () => {
  const user = userEvent.setup();
  renderEdit({ categoryId: "cat-drinks" });
  await user.click(key("Refund"));
  await user.click(key("Save changes"));
  const saved = updateTransaction.mock.lastCall?.[0];
  expect(saved.type).toBe("refund");
  const drinks = DEMO_CATEGORIES.find((category) => category.id === "cat-drinks");
  expect(saved.categoryId).toBe(drinks?.appliesTo.includes("refund") ? "cat-drinks" : null);
  await vi.waitFor(() => expect(router.back.mock.calls.length + router.push.mock.calls.length).toBe(1));
});

test("delete asks in place on the first tap and deletes on the second", async () => {
  const user = userEvent.setup();
  renderEdit();
  await user.click(key("Delete this transaction"));
  expect(deleteTransaction).not.toHaveBeenCalled();
  await user.click(key("Confirm delete"));
  expect(deleteTransaction).toHaveBeenCalledWith(transaction.id);
});

test("editing asks for just a date in the profile zone and preserves an unchanged day", async () => {
  const user = userEvent.setup();
  renderEdit();
  await user.click(screen.getByRole("button", { name: /^Date:/ }));
  const date = screen.getByLabelText("Date");
  expect(date).toHaveAttribute("type", "date");
  expect(date).toHaveValue("2026-10-11");
  expect(screen.queryByLabelText("Date and time")).toBeNull();
  await user.click(key("Save changes"));
  expect(updateTransaction).toHaveBeenCalledWith(expect.objectContaining({ occurredAt: transaction.occurredAt }));
});

test("changing the day saves that day without requesting a time", async () => {
  const user = userEvent.setup();
  renderEdit();
  await user.click(screen.getByRole("button", { name: /^Date:/ }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-10-08" } });
  await user.click(key("Save changes"));
  expect(updateTransaction).toHaveBeenCalledWith(expect.objectContaining({ occurredAt: "2026-10-08T05:00:00.000Z" }));
});

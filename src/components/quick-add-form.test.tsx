import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QuickAddForm } from "./quick-add-form";
import { DEMO_ACCOUNTS, DEMO_CATEGORIES } from "@/lib/demo-data";
import { DEFAULT_RATE } from "@/lib/money";
import { calendarDate } from "@/lib/calendar";
import { learnEntryHabits } from "@/lib/domain/entry-habits";
import { learnAccountHabits } from "@/lib/domain/account-habits";
import { DEMO_TRANSACTIONS } from "@/lib/demo-data";

const createTransaction = vi.hoisted(() => vi.fn());
const readEntryRate = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/transactions", () => ({ createTransaction }));
vi.mock("@/app/actions/entry-options", () => ({ readEntryRate }));

beforeEach(() => { createTransaction.mockReset(); readEntryRate.mockReset().mockResolvedValue({ ok: true, data: DEFAULT_RATE }); });

function renderForm() {
  return render(<QuickAddForm accounts={DEMO_ACCOUNTS} categories={DEMO_CATEGORIES} type="expense" />);
}

describe("transaction save feedback", () => {
  it("orders account row, category row, note-date row, keypad and pinned save button", () => {
    renderForm();
    const accountsRow = screen.getByRole("group", { name: "Account" });
    const categoriesRow = screen.getByRole("group", { name: "Category" });
    const noteInput = screen.getByLabelText("Note");
    const dateButton = screen.getByRole("button", { name: "Date: Today" });
    const keypad = screen.getByRole("group", { name: "Amount keypad" });
    const saveButton = screen.getByRole("button", { name: "Enter an amount" });

    expect(accountsRow.compareDocumentPosition(categoriesRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(categoriesRow.compareDocumentPosition(noteInput) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(noteInput.compareDocumentPosition(dateButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dateButton.compareDocumentPosition(keypad) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(keypad.compareDocumentPosition(saveButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Every account is one tap away in the rail, with search pinned beside it.
    expect(within(accountsRow).getAllByRole("button")).toHaveLength(DEMO_ACCOUNTS.length + 1);
    expect(within(accountsRow).getByRole("button", { name: /^ABA KHR/ })).toHaveAttribute("aria-pressed", "false");
    expect(within(accountsRow).getByRole("button", { name: "All accounts" })).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.queryByRole("button", { name: "More options" })).toBeNull();
    expect(saveButton).toBeDisabled();
  });

  it("shows the four most used categories plus an All categories button", async () => {
    const user = userEvent.setup();
    render(
      <QuickAddForm
        accounts={DEMO_ACCOUNTS}
        categories={DEMO_CATEGORIES}
        type="expense"
        categoryUsage={{ "cat-health": 40, "cat-drinks": 30 }}
      />,
    );

    const categoriesRow = screen.getByRole("group", { name: "Category" });
    const chips = within(categoriesRow).getAllByRole("button");
    expect(chips).toHaveLength(5);
    expect(chips[0]).toHaveAccessibleName("Health");
    expect(chips[1]).toHaveAccessibleName("Drinks");
    expect(within(categoriesRow).getByRole("button", { name: "All categories" })).toBeInTheDocument();

    await user.click(within(categoriesRow).getByRole("button", { name: "All categories" }));
    const dialog = screen.getByRole("dialog", { name: "Category" });
    await user.click(within(dialog).getByRole("button", { name: "Housing" }));
    const updatedChips = within(categoriesRow).getAllByRole("button");
    expect(updatedChips).toHaveLength(5);
    expect(updatedChips[0]).toHaveAccessibleName("Housing");
  });

  it("starts on the most recently used wallet and switches account and currency in one tap", async () => {
    const user = userEvent.setup();
    renderForm();
    const rail = within(screen.getByRole("group", { name: "Account" }));
    // With no learned habits, recent activity decides: Cash USD was used last.
    expect(rail.getByRole("button", { name: "Cash USD, $120.00" })).toHaveAttribute("aria-pressed", "true");
    await user.click(rail.getByRole("button", { name: /^Wing,/ }));
    expect(rail.getByRole("button", { name: /^Wing,/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent(/^៛$/);
  });

  it("starts on a main account and lets the sheet star another to the front", async () => {
    const user = userEvent.setup();
    render(<QuickAddForm accounts={DEMO_ACCOUNTS} categories={DEMO_CATEGORIES} type="expense" readOnly
      mainAccountIds={["acc-wing"]} />);
    const rail = within(screen.getByRole("group", { name: "Account" }));
    expect(rail.getAllByRole("button")[0]).toHaveAccessibleName(/^Wing,/);
    expect(rail.getAllByRole("button")[0]).toHaveAttribute("aria-pressed", "true");

    await user.click(rail.getByRole("button", { name: "All accounts" }));
    const sheet = within(screen.getByRole("dialog", { name: "Account" }));
    expect(sheet.getByRole("button", { name: "Remove Wing from main accounts" })).toHaveAttribute("aria-pressed", "true");
    await user.click(sheet.getByRole("button", { name: "Make Investment a main account" }));
    expect(sheet.getByRole("button", { name: "Remove Investment from main accounts" })).toHaveAttribute("aria-pressed", "true");
    // Both main accounts now lead; the selection itself does not move.
    const leading = rail.getAllByRole("button").slice(0, 2).map((pill) => pill.getAttribute("aria-label"));
    expect(leading.some((name) => name?.startsWith("Investment"))).toBe(true);
    expect(rail.getByRole("button", { name: /^Wing,/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("leads with the wallet this person uses most for this kind of entry", async () => {
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup();
    const line = { type: "expense" as const, amount: -100, currency: "KHR" as const, categoryId: null, notes: null, accountId: "acc-truemoney", transferGroupId: null };
    render(<QuickAddForm accounts={DEMO_ACCOUNTS} categories={DEMO_CATEGORIES} type="expense"
      accountHabits={learnAccountHabits([line, line, line])} />);
    const pills = within(screen.getByRole("group", { name: "Account" })).getAllByRole("button");
    expect(pills[0]).toHaveAccessibleName(/^TrueMoney/);
    expect(pills[0]).toHaveAttribute("aria-pressed", "true");
    for (const digit of "500") await user.click(screen.getByRole("button", { name: digit }));
    await user.click(screen.getByRole("button", { name: /^Save expense/ }));
    expect(createTransaction.mock.lastCall?.[0]).toMatchObject({ accountId: "acc-truemoney", currency: "KHR" });
  });

  it("keeps all five category tiles on screen at once", () => {
    renderForm();
    const tiles = within(screen.getByRole("group", { name: "Category" })).getAllByRole("button");
    expect(tiles).toHaveLength(5);
  });

  it("fills Drinks and Coffee for the learned KHR amount and keeps user edits", async () => {
    const user = userEvent.setup();
    createTransaction.mockResolvedValue({ ok: false, error: "Keep the draft" });
    const coffee = { ...DEMO_TRANSACTIONS[0], type: "expense" as const, currency: "KHR" as const,
      amount: -600000, categoryId: "cat-drinks", notes: "Coffee" };
    render(<QuickAddForm accounts={DEMO_ACCOUNTS} categories={DEMO_CATEGORIES} type="expense"
      habits={learnEntryHabits([coffee, coffee, coffee], DEMO_CATEGORIES)} />);
    await user.click(screen.getByRole("button", { name: "KHR" }));
    for (const digit of "6000") await user.click(screen.getByRole("button", { name: digit }));
    expect(screen.getByLabelText("Note")).toHaveValue("Coffee");
    expect(screen.getByText("Suggested from your usual entries. You can change the note or category.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Save expense, 6,000/ }));
    expect(createTransaction.mock.lastCall?.[0]).toMatchObject({ accountId: "acc-cash-khr", amount: "6000", currency: "KHR", categoryId: "cat-drinks", notes: "Coffee" });
    await user.clear(screen.getByLabelText("Note"));
    await user.type(screen.getByLabelText("Note"), "Lunch");
    const categoriesRow = screen.getByRole("group", { name: "Category" });
    expect(within(categoriesRow).getByRole("button", { name: "Food" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(categoriesRow).getByRole("button", { name: "Food" }));
    expect(within(categoriesRow).getByRole("button", { name: "Food" })).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "USD" }));
    expect(screen.getByLabelText("Note")).toHaveValue("Lunch");
    await user.click(screen.getByRole("button", { name: "Save expense, $6,000" }));
    expect(createTransaction.mock.lastCall?.[0]).toMatchObject({ currency: "USD", notes: "Lunch", categoryId: null });
  });

  it("removes an untouched habit suggestion when the amount or currency changes", async () => {
    const user = userEvent.setup();
    render(<QuickAddForm accounts={DEMO_ACCOUNTS} categories={DEMO_CATEGORIES} type="expense"
      habits={[{ type: "expense", amount: { minor: 600000, currency: "KHR" }, categoryId: "cat-drinks", note: "Coffee" }]} />);
    await user.click(screen.getByRole("button", { name: "KHR" }));
    for (const digit of "6000") await user.click(screen.getByRole("button", { name: digit }));
    expect(screen.getByLabelText("Note")).toHaveValue("Coffee");
    await user.click(screen.getByRole("button", { name: "USD" }));
    expect(screen.getByLabelText("Note")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "KHR" }));
    expect(screen.getByLabelText("Note")).toHaveValue("Coffee");
    await user.click(screen.getByRole("button", { name: "1" }));
    expect(screen.getByLabelText("Note")).toHaveValue("");
  });

  it("prefills amount, matching account, category and note from initialHabit", async () => {
    const user = userEvent.setup();
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    render(
      <QuickAddForm
        accounts={DEMO_ACCOUNTS}
        categories={DEMO_CATEGORIES}
        type="expense"
        initialHabit={{
          type: "expense",
          amount: { minor: 600000, currency: "KHR" },
          categoryId: "cat-drinks",
          note: "Coffee",
        }}
      />,
    );
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent("6,000៛");
    expect(screen.getByLabelText("Note")).toHaveValue("Coffee");
    expect(screen.getByRole("button", { name: "Drinks" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: /^Save expense, 6,000/ }));
    expect(createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "acc-cash-khr",
        currency: "KHR",
        amount: "6000",
        categoryId: "cat-drinks",
        notes: "Coffee",
      }),
    );
  });

  it("pastes and saves an exact bank amount, preserving the draft on invalid paste", async () => {
    const user = userEvent.setup(); renderForm();
    createTransaction.mockResolvedValue({ ok: false, error: "Keep the draft" });
    const clipboard = vi.spyOn(navigator.clipboard, "readText").mockResolvedValue("$1,234.56");
    await user.click(screen.getByRole("button", { name: "Paste amount" }));
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent("$1,234.56");
    clipboard.mockResolvedValue("1.234");
    await user.click(screen.getByRole("button", { name: "Paste amount" }));
    expect(screen.getByRole("alert")).toHaveTextContent("up to two decimal places");
    await user.click(screen.getByRole("button", { name: "Save expense, $1,234.56" }));
    expect(createTransaction.mock.lastCall?.[0]).toMatchObject({ amount: "1234.56", currency: "USD" });
    clipboard.mockRestore();
  });

  it("supports native paste and keeps the draft when clipboard permission is denied", async () => {
    const user = userEvent.setup(); renderForm();
    const clipboard = vi.spyOn(navigator.clipboard, "readText").mockRejectedValue(new Error("Denied"));
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Paste amount" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Clipboard access is unavailable");
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent("$5");
    fireEvent.paste(screen.getByLabelText("Amount entered"), { clipboardData: { getData: () => "25.50" } });
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent("$25.50");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    clipboard.mockRestore();
  });

  it("suggests from the note and preserves an explicit clear when the note changes", async () => {
    createTransaction.mockResolvedValue({ ok: false, error: "Keep the draft" });
    const user = userEvent.setup(); renderForm();
    await user.type(screen.getByLabelText("Note"), "Brown coffee");
    expect(screen.getByText("Suggested from your note. Choose another category or clear it.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(createTransaction.mock.lastCall?.[0]).toMatchObject({ categoryId: "cat-drinks" });
    await user.click(within(screen.getByRole("group", { name: "Category" })).getByRole("button", { name: "Drinks" }));
    await user.clear(screen.getByLabelText("Note"));
    await user.type(screen.getByLabelText("Note"), "Rent");
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(createTransaction.mock.lastCall?.[0]).toMatchObject({ categoryId: null });
  });

  it("keeps a manually selected category when the note suggests another", async () => {
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup(); renderForm();
    await user.click(screen.getByRole("button", { name: "Shopping" }));
    await user.type(screen.getByLabelText("Note"), "Coffee");
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(createTransaction.mock.lastCall?.[0]).toMatchObject({ categoryId: "cat-shopping" });
  });

  it("saves a chosen date and visible note without opening a picker, then returns to today", async () => {
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup();
    render(<QuickAddForm accounts={DEMO_ACCOUNTS} categories={DEMO_CATEGORIES} type="expense" initialDate="2026-10-11" />);
    expect(screen.getByLabelText("Note").closest("details")).toBeNull();
    await user.type(screen.getByLabelText("Note"), "Dinner with family");
    await user.click(screen.getByRole("button", { name: "Date: Today" }));
    await user.click(screen.getByRole("button", { name: "Yesterday" }));
    expect(screen.getByRole("button", { name: "Date: Yesterday" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(createTransaction).toHaveBeenCalledWith(expect.objectContaining({ notes: "Dinner with family", occurredAt: "2026-10-10T05:00:00.000Z" }));
    expect(screen.getByLabelText("Note")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: /^Date:/ }));
    expect(screen.getByLabelText("Date")).toHaveValue(calendarDate(new Date()));
  });

  it("refuses a missing date without submitting or losing the note", async () => {
    const user = userEvent.setup(); renderForm();
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.type(screen.getByLabelText("Note"), "Keep me");
    await user.click(screen.getByRole("button", { name: "Date: Today" }));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Save expense, $5" })).toBeDisabled();
    expect(screen.getByLabelText("Note")).toHaveValue("Keep me");
    expect(createTransaction).not.toHaveBeenCalled();
  });

  it("searches a distant KHR wallet and a category in dialog sheets and returns focus when dismissed", async () => {
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup(); renderForm();
    const allAccountsTrigger = screen.getByRole("button", { name: "All accounts" });
    await user.click(allAccountsTrigger);
    const accountDialog = screen.getByRole("dialog", { name: "Account" });
    await user.type(within(accountDialog).getByRole("searchbox", { name: "Search accounts" }), "TrueMoney");
    await user.click(within(accountDialog).getByRole("button", { name: "TrueMoney" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "." })).toBeEnabled();

    const searchCategoriesTrigger = screen.getByRole("button", { name: "All categories" });
    await user.click(searchCategoriesTrigger);
    const categoryDialog = screen.getByRole("dialog", { name: "Category" });
    expect(categoryDialog).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(searchCategoriesTrigger).toHaveFocus();

    await user.click(searchCategoriesTrigger);
    const reopenedDialog = screen.getByRole("dialog", { name: "Category" });
    await user.type(within(reopenedDialog).getByRole("searchbox", { name: "Search categories" }), "Health");
    await user.click(within(reopenedDialog).getByRole("button", { name: "Health" }));
    for (const digit of "6000") await user.click(screen.getByRole("button", { name: digit }));
    await user.click(screen.getByRole("button", { name: /^Save expense, 6,000/ }));
    expect(createTransaction).toHaveBeenCalledWith(expect.objectContaining({ accountId: "acc-truemoney", currency: "KHR", amount: "6000", categoryId: "cat-health" }));
  });

  it("confirms the saved amount after clearing the keypad", async () => {
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "5" }));
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent(/^\$5$/);
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(screen.getByRole("status", { name: "Save confirmation" })).toHaveTextContent("Saved $5.00");
    // Cleared back to the bare symbol: no "$0.00" pretending to be an amount.
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent(/^\$$/);
  });

  it("keeps input on failure and allows a retry", async () => {
    createTransaction.mockResolvedValueOnce({ ok: false, error: "Please try again." }).mockResolvedValueOnce({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Please try again.");
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent(/^\$5$/);
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(createTransaction).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status", { name: "Save confirmation" })).toHaveTextContent("Saved $5.00");
  });

  it("releases the saving state if the request throws", async () => {
    createTransaction.mockRejectedValue(new Error("network"));
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Check Activity");
    expect(screen.getByRole("button", { name: "Save expense, $5" })).toBeEnabled();
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent(/^\$5$/);
  });

  it("disables editing and duplicate submissions until the save finishes", async () => {
    let finish!: (value: { ok: true; data: { id: string } }) => void;
    createTransaction.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(screen.getByRole("button", { name: "Save expense, $5" }));
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "1" })).toBeDisabled();
    expect(createTransaction).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true, data: { id: "saved" } }));
    expect(screen.getByRole("status", { name: "Save confirmation" })).toHaveTextContent("Saved $5.00");
  });

  it("switches the account with KHR and saves whole riel", async () => {
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole("button", { name: "KHR" }));
    expect(screen.getByRole("button", { name: "." })).toBeEnabled();
    for (const digit of "12000") await user.click(screen.getByRole("button", { name: digit }));
    await user.click(screen.getByRole("button", { name: /^Save expense, 12,000/ }));
    expect(createTransaction).toHaveBeenCalledWith(expect.objectContaining({ currency: "KHR", amount: "12000", accountId: "acc-cash-khr" }));
    expect(screen.getByRole("status", { name: "Save confirmation" })).toHaveTextContent("12,000៛");
  });

  it("offers the 000 key for KHR and disables it after a decimal point", async () => {
    createTransaction.mockResolvedValue({ ok: true, data: { id: "saved" } });
    const user = userEvent.setup();
    renderForm();
    expect(screen.queryByRole("button", { name: "000" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "KHR" }));
    const tripleZero = screen.getByRole("button", { name: "000" });
    expect(tripleZero).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "5" }));
    await user.click(tripleZero);
    expect(screen.getByLabelText("Amount entered")).toHaveTextContent("5,000៛");
    await user.click(screen.getByRole("button", { name: "." }));
    expect(screen.getByRole("button", { name: "000" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /^Save expense, 5,000/ }));
    expect(createTransaction).toHaveBeenCalledWith(expect.objectContaining({ currency: "KHR", amount: "5000." }));
  });
});

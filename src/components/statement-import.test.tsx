import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { StatementSummary } from "@/app/actions/screenshot-import";
import type { ExtractedLine, ImportDraft } from "@/lib/domain/screenshot-import";
import type { AccountBalance, Category } from "@/lib/domain/types";

const mocks = vi.hoisted(() => ({
  extractStatement: vi.fn(),
  save: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/app/actions/screenshot-import", () => ({
  extractAndPrepareStatement: mocks.extractStatement,
  saveImport: mocks.save,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));

import { StatementImport } from "./statement-import";

function account(id: string, name: string, currency: "USD" | "KHR" = "USD"): AccountBalance {
  return {
    accountId: id,
    userId: "user",
    name,
    institution: "ABA Bank",
    type: "bank",
    currency,
    icon: null,
    color: null,
    isActive: true,
    includeInNetWorth: true,
    sortOrder: 0,
    countsTowardNetWorth: true,
    currentBalance: 0,
    transactionCount: 0,
    lastActivityAt: null,
  };
}

const category = (id: string, name: string, appliesTo: Category["appliesTo"]): Category => ({
  id,
  userId: "user",
  parentId: null,
  name,
  icon: null,
  color: null,
  appliesTo,
  isSystem: true,
  sortOrder: 0,
});

const accounts = [
  account("usd-main", "ABA Dollar Checking", "USD"),
  account("usd-joint", "ABA Dollar Joint", "USD"),
  account("khr-joint", "ABA Riel Joint", "KHR"),
];
const categories = [
  category("food", "Food", ["expense"]),
  category("drinks", "Drinks", ["expense"]),
  category("refund", "Refund", ["income"]),
];

const sampleLine = (overrides: Partial<ExtractedLine> = {}): ExtractedLine => ({
  direction: "paid",
  counterparty: "NOODLE HOUSE",
  amount: "28.60",
  currency: "USD",
  accountNumber: "010203405",
  date: "2026-12-17",
  time: "19:43",
  dateHeader: "explicit",
  categoryGuess: null,
  reference: "100FT00000000101",
  ...overrides,
});

function sampleDraft(overrides: Partial<ImportDraft> & { line?: ExtractedLine } = {}): ImportDraft {
  const line = overrides.line ?? sampleLine();
  const base = line.direction === "paid" ? line.counterparty : `From ${line.counterparty}`;
  return {
    key: `${line.counterparty}|${line.date}|${line.time}|${line.reference ?? ""}`,
    line,
    type: line.direction === "paid" ? "expense" : "income",
    notes: line.reference ? `${base} · REF# ${line.reference}` : base,
    occurredAt: "2026-12-17T12:43:00.000Z",
    amount: { minor: 2860, currency: "USD" },
    accountId: null,
    accountKnown: false,
    categoryId: "food",
    categorySource: "history",
    duplicate: false,
    include: true,
    problem: null,
    ...overrides,
  };
}

function sampleSummary(overrides: Partial<StatementSummary> = {}): StatementSummary {
  return {
    bank: "ABA Bank",
    accountHolder: "SOKHA CHAN",
    accountType: "Savings",
    accountNumber: "010203405",
    currency: "USD",
    periodFrom: "2026-12-01",
    periodTo: "2026-12-25",
    openingBalance: { minor: 48328, currency: "USD" },
    totalMoneyIn: { minor: 49468, currency: "USD" },
    totalMoneyOut: { minor: 71705, currency: "USD" },
    endingBalance: { minor: 26091, currency: "USD" },
    parsedMoneyIn: { minor: 49468, currency: "USD" },
    parsedMoneyOut: { minor: 71705, currency: "USD" },
    reconciled: true,
    reconciliationNote: null,
    transactionCount: 2,
    rememberedAccountId: null,
    numberConflict: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("StatementImport", () => {
  test("requires an explicit account choice for an unremembered number, links all rows at once, and saves with source statement", async () => {
    mocks.extractStatement.mockResolvedValue({
      ok: true,
      data: {
        statement: sampleSummary(),
        drafts: [
          sampleDraft(),
          sampleDraft({
            line: sampleLine({ counterparty: "COFFEE BAR", amount: "3.28", date: "2026-12-23", time: "17:29", reference: "100FT00000000102" }),
            amount: { minor: 328, currency: "USD" },
            categoryId: "drinks",
          }),
        ],
      },
    });
    mocks.save.mockResolvedValue({ ok: true, data: { created: 2 } });

    const user = userEvent.setup();
    render(
      <StatementImport
        accounts={accounts}
        categories={categories}
        bankNumbers={{ "usd-main": "009888777" }}
      />,
    );
    await user.upload(
      screen.getByLabelText("Choose PDF statements"),
      [new File(["%PDF-1.4"], "statement.pdf", { type: "application/pdf" })],
    );

    expect(await screen.findByText("ABA Bank · 010 203 405")).toBeInTheDocument();
    expect(screen.getByText("Balances match")).toBeInTheDocument();
    // Save is blocked until the user explicitly chooses which account holds 010 203 405.
    expect(screen.getByRole("button", { name: "Add 2 entries" })).toBeDisabled();

    // Selecting an account that already remembers another number warns honestly instead of promising.
    await user.selectOptions(screen.getByLabelText("Link 010 203 405 to account"), "usd-main");
    expect(screen.getByText(/already remembers 009 888 777/i)).toBeInTheDocument();

    // Switching to an unlinked account promises to remember it and enables Save.
    await user.selectOptions(screen.getByLabelText("Link 010 203 405 to account"), "usd-joint");
    expect(screen.getByText("This account number will be remembered when you save.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add 2 entries" }));
    expect(mocks.save).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ accountId: "usd-joint", categoryId: "food" }),
        expect.objectContaining({ accountId: "usd-joint", categoryId: "drinks" }),
      ]),
      { source: "statement" },
    );
    expect(mocks.push).toHaveBeenCalledWith("/transactions");
  });

  test("hiding already-added entries excludes hidden ticked rows from saving", async () => {
    mocks.extractStatement.mockResolvedValue({
      ok: true,
      data: {
        statement: sampleSummary({ rememberedAccountId: "usd-joint" }),
        drafts: [
          sampleDraft({ accountId: "usd-joint", accountKnown: true }),
          sampleDraft({
            line: sampleLine({ counterparty: "OLD SHOP", reference: "100FT00000000199" }),
            accountId: "usd-joint",
            accountKnown: true,
            duplicate: true,
            include: false,
          }),
        ],
      },
    });
    mocks.save.mockResolvedValue({ ok: true, data: { created: 1 } });

    const user = userEvent.setup();
    render(<StatementImport accounts={accounts} categories={categories} />);
    await user.upload(
      screen.getByLabelText("Choose PDF statements"),
      [new File(["%PDF-1.4"], "statement.pdf", { type: "application/pdf" })],
    );

    expect(await screen.findByText(/Matched to/)).toBeInTheDocument();
    // Tick the duplicate, then hide duplicates: the hidden duplicate must NOT be saved.
    await user.click(screen.getByRole("checkbox", { name: /Include OLD SHOP/ }));
    expect(screen.getByRole("button", { name: "Add 2 entries" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Hide already added" }));
    expect(screen.queryByText("OLD SHOP")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add 1 entry" }));
    expect(mocks.save).toHaveBeenCalledWith(
      [expect.objectContaining({ line: expect.objectContaining({ counterparty: "NOODLE HOUSE" }) })],
      { source: "statement" },
    );
  });

  test("rejects PDFs over 4 MB on the client before calling the server", async () => {
    const user = userEvent.setup();
    render(<StatementImport accounts={accounts} categories={categories} />);
    const oversized = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "huge.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText("Choose PDF statements"), [oversized]);

    expect(await screen.findByText(/under 4 MB/i)).toBeInTheDocument();
    expect(mocks.extractStatement).not.toHaveBeenCalled();
  });

  test("selecting an account for an unremembered statement flags and unticks existing duplicates on that account", async () => {
    mocks.extractStatement.mockResolvedValue({
      ok: true,
      data: {
        statement: sampleSummary(),
        drafts: [
          sampleDraft({
            duplicateAccountIds: ["usd-joint"],
          }),
          sampleDraft({
            line: sampleLine({ counterparty: "COFFEE BAR", amount: "3.28", date: "2026-12-23", time: "17:29", reference: "100FT00000000102" }),
            amount: { minor: 328, currency: "USD" },
            categoryId: "drinks",
            duplicateAccountIds: [],
          }),
        ],
      },
    });
    mocks.save.mockResolvedValue({ ok: true, data: { created: 1 } });

    const user = userEvent.setup();
    render(<StatementImport accounts={accounts} categories={categories} />);
    await user.upload(
      screen.getByLabelText("Choose PDF statements"),
      [new File(["%PDF-1.4"], "statement.pdf", { type: "application/pdf" })],
    );

    expect(await screen.findByText("ABA Bank · 010 203 405")).toBeInTheDocument();
    expect(screen.queryByText("Already added")).not.toBeInTheDocument();

    // Toggling Deselect all -> Select all before choosing the account must NOT prevent auto-unticking duplicates.
    await user.click(screen.getByRole("button", { name: "Deselect all" }));
    await user.click(screen.getByRole("button", { name: "Select all" }));

    // Choosing usd-joint immediately flags NOODLE HOUSE as duplicate and unticks it.
    await user.selectOptions(screen.getByLabelText("Link 010 203 405 to account"), "usd-joint");
    expect(screen.getByText("Already added")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 1 entry" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Add 1 entry" }));
    expect(mocks.save).toHaveBeenCalledWith(
      [expect.objectContaining({ accountId: "usd-joint", line: expect.objectContaining({ counterparty: "COFFEE BAR" }) })],
      { source: "statement" },
    );
  });
});

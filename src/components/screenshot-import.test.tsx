import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { ExtractedLine, ImportDraft } from "@/lib/domain/screenshot-import";
import type { AccountBalance, Category } from "@/lib/domain/types";

const mocks = vi.hoisted(() => ({
  extract: vi.fn(),
  extractAndPrepare: vi.fn(),
  prepare: vi.fn(),
  save: vi.fn(),
  shrink: vi.fn(),
  captureDate: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/app/actions/screenshot-import", () => ({
  extractScreenshot: mocks.extract,
  extractAndPrepareScreenshot: mocks.extractAndPrepare,
  prepareImport: mocks.prepare,
  saveImport: mocks.save,
}));
vi.mock("@/lib/image-shrink", () => ({
  shrinkImage: mocks.shrink,
  readScreenshotCaptureDate: mocks.captureDate,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));

import { ScreenshotImport } from "./screenshot-import";

function account(id: string, name: string, currency: "USD" | "KHR" = "USD"): AccountBalance {
  return {
    accountId: id, userId: "user", name, institution: "ABA", type: "bank", currency, icon: null, color: null,
    isActive: true, includeInNetWorth: true, sortOrder: 0, countsTowardNetWorth: true, currentBalance: 0,
    transactionCount: 0, lastActivityAt: null,
  };
}
const category = (id: string, name: string, appliesTo: Category["appliesTo"]): Category =>
  ({ id, userId: "user", parentId: null, name, icon: null, color: null, appliesTo, isSystem: true, sortOrder: 0 });

const accounts = [account("usd", "ABA USD"), account("khr", "ABA KHR", "KHR")];
const categories = [category("food", "Food", ["expense"]), category("drinks", "Drinks", ["expense"]), category("refund", "Refund", ["income"])];

const line = (overrides: Partial<ExtractedLine> = {}): ExtractedLine => ({
  direction: "paid", counterparty: "PURADAK CHICKEN", amount: "28.60", currency: "USD",
  accountNumber: "020137520", date: "2026-12-17", time: "19:43", categoryGuess: null, ...overrides,
});

function draft(overrides: Partial<ImportDraft> & { line?: ExtractedLine } = {}): ImportDraft {
  const l = overrides.line ?? line();
  return {
    key: `${l.counterparty}|${l.date}|${l.time}`, line: l, type: l.direction === "paid" ? "expense" : "income",
    notes: l.direction === "paid" ? l.counterparty : `From ${l.counterparty}`, occurredAt: "2026-12-17T12:43:00.000Z",
    amount: { minor: 2860, currency: "USD" }, accountId: "usd", accountKnown: true,
    categoryId: "food", categorySource: "history", duplicate: false, include: true, problem: null, ...overrides,
  };
}

async function importWith(drafts: ImportDraft[]) {
  mocks.extractAndPrepare.mockResolvedValue({ ok: true, data: { drafts } });
  const user = userEvent.setup();
  render(<ScreenshotImport accounts={accounts} categories={categories} />);
  await user.upload(screen.getByLabelText("Choose screenshots"), [new File(["x"], "a.png", { type: "image/png" })]);
  await screen.findByRole("button", { name: /^Add/ });
  return user;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.shrink.mockResolvedValue(new Blob(["jpeg"], { type: "image/jpeg" }));
  mocks.captureDate.mockResolvedValue(null);
});

describe("ScreenshotImport", () => {
  test("uses the single-round-trip fast path for one screenshot and shows the count on the button", async () => {
    mocks.captureDate.mockResolvedValue("2026-12-18");
    await importWith([
      draft(),
      draft({ line: line({ counterparty: "KANEL COFFEE", time: "09:10" }), amount: { minor: 450, currency: "USD" }, categoryId: "drinks" }),
    ]);
    expect(mocks.extractAndPrepare).toHaveBeenCalledTimes(1);
    const form = mocks.extractAndPrepare.mock.calls[0][0] as FormData;
    expect(form.get("image")).toBeInstanceOf(Blob);
    expect(form.get("capturedDate")).toBe("2026-12-18");
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Add 2 entries" })).toBeEnabled();
    expect(screen.getByText("-$28.60")).toBeInTheDocument();
  });

  test("duplicates arrive unticked and say so", async () => {
    await importWith([draft(), draft({ line: line({ time: "19:54" }), duplicate: true, include: false })]);
    expect(screen.getByText("Already added")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox", { name: /Include PURADAK CHICKEN/ }).filter((box) => (box as HTMLInputElement).checked)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Add 1 entry" })).toBeInTheDocument();
  });

  test("a guessed category is marked, and the mark goes once the user picks", async () => {
    const user = await importWith([draft({ categoryId: "drinks", categorySource: "ai" })]);
    expect(screen.getByText("(guess)")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Category for PURADAK CHICKEN" }), "food");
    expect(screen.queryByText("(guess)")).not.toBeInTheDocument();
  });

  test("a ticked row without a category blocks saving until one is picked", async () => {
    const user = await importWith([draft({ categoryId: null, categorySource: null })]);
    expect(screen.getByText("Pick a category")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 1 entry" })).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Category for PURADAK CHICKEN" }), "food");
    expect(screen.getByRole("button", { name: "Add 1 entry" })).toBeEnabled();
  });

  test("only accounts in the line's currency are offered", async () => {
    await importWith([draft({ accountKnown: false })]);
    const select = screen.getByRole("combobox", { name: "Account for PURADAK CHICKEN" });
    expect([...(select as HTMLSelectElement).options].map((option) => option.value)).toEqual(["usd"]);
    expect(screen.getByText("Check account ..520")).toBeInTheDocument();
  });

  test("a row with an unreadable amount cannot be ticked and shows why", async () => {
    await importWith([draft(), draft({ line: line({ time: "20:00" }), amount: null, include: false, problem: 'Could not read the amount "7,15".' })]);
    expect(screen.getByText('Could not read the amount "7,15".')).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox").filter((box) => (box as HTMLInputElement).disabled)).toHaveLength(1);
  });

  test("a future-dated row can be moved to an earlier date inline, unlocking it to save", async () => {
    mocks.save.mockResolvedValue({ ok: true, data: { created: 1 } });
    const futureLine = line({ counterparty: "CHHENGHEANG SAO", date: "2099-12-19", time: "11:14" });
    const user = await importWith([
      draft({ line: futureLine, include: false, problem: "That date is in the future." }),
    ]);

    expect(screen.getByText("That date is in the future.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 0 entries" })).toBeDisabled();

    const dateInput = screen.getByLabelText("Date for CHHENGHEANG SAO");
    fireEvent.change(dateInput, { target: { value: "2026-12-18" } });

    expect(screen.queryByText("That date is in the future.")).not.toBeInTheDocument();
    const saveButton = screen.getByRole("button", { name: "Add 1 entry" });
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/transactions"));
    expect(mocks.save).toHaveBeenCalledWith([
      expect.objectContaining({
        accountId: "usd",
        categoryId: "food",
        line: expect.objectContaining({ counterparty: "CHHENGHEANG SAO", date: "2026-12-18", time: "11:14" }),
      }),
    ]);
  });

  test("saves the ticked rows with their chosen account and category, then opens Activity", async () => {
    mocks.save.mockResolvedValue({ ok: true, data: { created: 1 } });
    const user = await importWith([draft(), draft({ line: line({ time: "19:54" }), duplicate: true, include: false })]);
    await user.click(screen.getByRole("button", { name: "Add 1 entry" }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/transactions"));
    expect(mocks.save).toHaveBeenCalledWith([{ key: draft().key, accountId: "usd", categoryId: "food", line: line() }]);
  });

  test("multi-screenshot upload reports a failed screenshot while keeping the others", async () => {
    mocks.extract
      .mockResolvedValueOnce({ ok: false, error: "The free AI limit is used up for now. Try again later." })
      .mockResolvedValueOnce({ ok: true, data: { lines: [line()] } });
    mocks.prepare.mockResolvedValue({ ok: true, data: { drafts: [draft()] } });
    const user = userEvent.setup();
    render(<ScreenshotImport accounts={accounts} categories={categories} />);
    await user.upload(screen.getByLabelText("Choose screenshots"), [
      new File(["x"], "a.png", { type: "image/png" }),
      new File(["y"], "b.png", { type: "image/png" }),
    ]);
    expect(await screen.findByText("Screenshot 1: The free AI limit is used up for now. Try again later.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Add 1 entry" })).toBeInTheDocument();
  });

  test("a save failure is shown and nothing navigates", async () => {
    mocks.save.mockResolvedValue({ ok: false, error: "ABA KHR holds KHR, this line is USD." });
    const user = await importWith([draft()]);
    await user.click(screen.getByRole("button", { name: "Add 1 entry" }));
    expect(await screen.findByText("ABA KHR holds KHR, this line is USD.")).toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();
  });
});

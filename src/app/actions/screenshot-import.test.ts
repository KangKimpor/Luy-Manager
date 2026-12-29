import { beforeEach, describe, expect, test, vi } from "vitest";

import { DEFAULT_RATE } from "@/lib/money";
import type { AccountBalance, Category } from "@/lib/domain/types";
import type { ExtractedLine } from "@/lib/domain/screenshot-import";
import { type FakeResponder, fakeSupabase, hasStep } from "@/test/fake-supabase";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), context: vi.fn(), refresh: vi.fn(), configured: vi.fn(), read: vi.fn(),
  accounts: vi.fn(), numbers: vi.fn(), main: vi.fn(), history: vi.fn(), categories: vi.fn(),
  candidates: vi.fn(), profile: vi.fn(), rate: vi.fn(), telegram: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireUserId: mocks.auth }));
vi.mock("@/lib/data/client", () => ({ dataContext: mocks.context }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
vi.mock("@/lib/ai/screenshot-reader", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/screenshot-reader")>()),
  isScreenshotImportConfigured: mocks.configured,
  readTransactionScreenshot: mocks.read,
}));
vi.mock("@/lib/data/accounts", () => ({ listActiveAccountBalances: mocks.accounts, listAccountBankNumbers: mocks.numbers, listMainAccountIds: mocks.main }));
vi.mock("@/lib/data/transactions", () => ({ listEntryHabitLines: mocks.history, listImportCandidates: mocks.candidates }));
vi.mock("@/lib/data/reference", () => ({ listCategories: mocks.categories, getProfile: mocks.profile }));
vi.mock("@/lib/rates/repository", () => ({ loadUsdKhrRate: mocks.rate }));
vi.mock("@/lib/telegram/report-refresh", () => ({ queueTelegramReportRefresh: mocks.telegram }));

import { ScreenshotReadError } from "@/lib/ai/screenshot-reader";
import {
  extractAndPrepareScreenshot,
  extractAndPrepareStatement,
  extractScreenshot,
  prepareImport,
  saveImport,
  updateStatementsAutomatically,
} from "./screenshot-import";

const USD = "11111111-2222-4333-8444-555555555555";
const KHR = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const FOOD = "99999999-8888-4777-8666-555555555555";

function account(id: string, currency: "USD" | "KHR", name: string): AccountBalance {
  return {
    accountId: id, userId: "user", name, institution: "ABA", type: "bank", currency, icon: null, color: null,
    isActive: true, includeInNetWorth: true, sortOrder: 0, countsTowardNetWorth: true, currentBalance: 0,
    transactionCount: 0, lastActivityAt: null,
  };
}
const food: Category = { id: FOOD, userId: "user", parentId: null, name: "Food", icon: null, color: null, appliesTo: ["expense"], isSystem: true, sortOrder: 0 };

const line: ExtractedLine = {
  direction: "paid", counterparty: "PURADAK CHICKEN", amount: "28.60", currency: "USD",
  accountNumber: "020137520", date: "2026-12-17", time: "19:43", categoryGuess: "Food",
};

let respond: FakeResponder;
let db: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  vi.clearAllMocks();
  respond = () => undefined;
  db = fakeSupabase((call) => respond(call));
  mocks.auth.mockResolvedValue("user");
  mocks.context.mockResolvedValue({ userId: "user", supabase: db.client });
  mocks.configured.mockReturnValue(true);
  mocks.accounts.mockResolvedValue([account(USD, "USD", "ABA USD"), account(KHR, "KHR", "ABA KHR")]);
  mocks.numbers.mockResolvedValue({});
  mocks.main.mockResolvedValue([]);
  mocks.history.mockResolvedValue([]);
  mocks.categories.mockResolvedValue([food]);
  mocks.candidates.mockResolvedValue([]);
  mocks.profile.mockResolvedValue({ baseCurrency: "USD", timezone: "Asia/Phnom_Penh" });
  mocks.rate.mockResolvedValue({ rate: DEFAULT_RATE });
});

function form(file: File | string | null) {
  const data = new FormData();
  if (file !== null) data.set("image", file);
  return data;
}

describe("extractScreenshot", () => {
  const jpeg = () => new File([new Uint8Array([1, 2, 3])], "shot.jpg", { type: "image/jpeg" });

  test("sends the image as base64 with category names and returns the lines", async () => {
    mocks.read.mockResolvedValue([line]);
    expect(await extractScreenshot(form(jpeg()))).toEqual({ ok: true, data: { lines: [line] } });
    const [image, options] = mocks.read.mock.calls[0];
    expect(image).toEqual({ data: "AQID", mimeType: "image/jpeg" });
    expect(options).toMatchObject({ expenseCategories: ["Food"], incomeCategories: [] });
    expect(options.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("refuses when signed out, not set up, or not an image", async () => {
    mocks.read.mockResolvedValue([]);
    expect(await extractScreenshot(form("text"))).toEqual({ ok: false, error: "Choose a screenshot image." });
    expect(await extractScreenshot(form(new File(["x"], "a.txt", { type: "text/plain" })))).toEqual({ ok: false, error: "Choose a screenshot image." });
    expect(await extractScreenshot(form(new File([new Uint8Array(900_001)], "big.jpg", { type: "image/jpeg" }))))
      .toEqual({ ok: false, error: "That screenshot is too large. Try a smaller one." });
    mocks.configured.mockReturnValue(false);
    expect(await extractScreenshot(form(jpeg()))).toEqual({ ok: false, error: "Screenshot import is not set up on this server." });
    mocks.auth.mockRejectedValue(new Error("Sign in to continue."));
    expect(await extractScreenshot(form(jpeg()))).toEqual({ ok: false, error: "Sign in to continue." });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  test("uses capturedDate and category hints from form data to avoid an extra DB read", async () => {
    mocks.read.mockResolvedValue([line]);
    const data = form(jpeg());
    data.set("capturedDate", "2026-12-18");
    data.set("expenseCategories", JSON.stringify(["Food", "Drinks"]));
    data.set("incomeCategories", JSON.stringify(["Refund"]));

    expect(await extractScreenshot(data)).toEqual({ ok: true, data: { lines: [line] } });
    expect(mocks.categories).not.toHaveBeenCalled();
    expect(mocks.read.mock.calls[0][1]).toMatchObject({
      today: "2026-12-18",
      expenseCategories: ["Food", "Drinks"],
      incomeCategories: ["Refund"],
    });
  });

  test("ignores a future capturedDate and falls back to today", async () => {
    mocks.read.mockResolvedValue([line]);
    const data = form(jpeg());
    data.set("capturedDate", "2099-01-01");
    await extractScreenshot(data);
    expect(mocks.read.mock.calls[0][1].today).not.toBe("2099-01-01");
  });

  test("passes the reader's own message through", async () => {
    mocks.read.mockRejectedValue(new ScreenshotReadError("The free AI limit is used up for now. Try again later."));
    expect(await extractScreenshot(form(jpeg()))).toEqual({ ok: false, error: "The free AI limit is used up for now. Try again later." });
  });
});

describe("extractAndPrepareScreenshot", () => {
  const jpeg = () => new File([new Uint8Array([1, 2, 3])], "shot.jpg", { type: "image/jpeg" });

  test("extracts and prepares drafts in a single action call", async () => {
    mocks.read.mockResolvedValue([line]);
    const result = await extractAndPrepareScreenshot(form(jpeg()));
    expect(result.ok && result.data.drafts[0]).toMatchObject({
      accountId: USD,
      categoryId: FOOD,
      categorySource: "ai",
      include: true,
    });
    expect(mocks.candidates).toHaveBeenCalledTimes(1);
  });
});

describe("prepareImport", () => {
  test("builds drafts against the ledger around the screenshot's dates", async () => {
    const result = await prepareImport([line]);
    expect(result.ok && result.data.drafts[0]).toMatchObject({ accountId: USD, categoryId: FOOD, categorySource: "ai", include: true });
    const [from, to] = mocks.candidates.mock.calls[0];
    expect(from.toISOString() < "2026-12-17T00:00:00.000Z").toBe(true);
    expect(to.toISOString() > "2026-12-17T23:59:00.000Z").toBe(true);
  });

  test("an impossible or far-off date fails its own row, not the batch, and does not widen the ledger window", async () => {
    const result = await prepareImport([line, { ...line, date: "2026-13-01" }, { ...line, date: "2016-12-17", counterparty: "OLD" }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.drafts[1].problem).toBe("The date or time on this line could not be read.");
    const [from] = mocks.candidates.mock.calls[0];
    expect(from.toISOString() > "2026-12-01T00:00:00.000Z").toBe(true);
  });

  test("refuses malformed lines and too many of them", async () => {
    expect(await prepareImport([{ ...line, currency: "THB" } as never])).toMatchObject({ ok: false });
    expect(await prepareImport(Array(201).fill(line))).toMatchObject({ ok: false });
  });
});

describe("saveImport", () => {
  const entry = { key: "k", accountId: USD, categoryId: FOOD, line };

  test("writes every entry in one insert, re-derived from the line, currency from the account", async () => {
    respond = (call) => (call.table === "accounts" ? { data: [{ id: USD }] } : undefined);
    const second = { ...entry, key: "k2", line: { ...line, counterparty: "KANEL COFFEE", amount: "6,000.00", currency: "KHR" as const, accountNumber: "020137561" }, accountId: KHR, categoryId: null };
    expect(await saveImport([entry, second])).toEqual({ ok: true, data: { created: 2 } });

    const inserts = db.callsTo("transactions", "insert");
    expect(inserts).toHaveLength(1);
    expect(inserts[0].payload).toMatchObject([
      { user_id: "user", account_id: USD, amount: -2860, currency: "USD", category_id: FOOD, notes: "PURADAK CHICKEN", occurred_at: "2026-12-17T12:43:00.000Z", created_via: "screenshot" },
      { account_id: KHR, amount: -600000, currency: "KHR", category_id: null, notes: "KANEL COFFEE" },
    ]);
    expect(mocks.refresh).toHaveBeenCalledWith("/transactions");
    expect(mocks.telegram).toHaveBeenCalledWith("user");
  });

  test("a line in another currency than its account is refused, never converted", async () => {
    expect(await saveImport([{ ...entry, accountId: KHR }])).toEqual({ ok: false, error: "ABA KHR holds KHR, this line is USD." });
    expect(db.callsTo("transactions", "insert")).toHaveLength(0);
  });

  test("an account that is not one of the caller's open accounts is refused", async () => {
    expect(await saveImport([{ ...entry, accountId: "77777777-2222-4333-8444-555555555555" }])).toEqual({ ok: false, error: "That account is not available. Reload and try again." });
  });

  test("a category that is not the caller's, or not for that type, is refused", async () => {
    expect(await saveImport([{ ...entry, categoryId: "77777777-2222-4333-8444-555555555555" }])).toEqual({ ok: false, error: "That category is not available. Reload and try again." });
    expect(await saveImport([{ ...entry, line: { ...line, direction: "received" } }])).toEqual({ ok: false, error: "That category is not available. Reload and try again." });
  });

  test("a line with a problem is refused with that problem", async () => {
    expect(await saveImport([{ ...entry, line: { ...line, amount: "7,15" } }])).toEqual({ ok: false, error: 'Could not read the amount "7,15".' });
  });

  test("remembers the number on an owned account that has none", async () => {
    await saveImport([entry]);
    const [update] = db.callsTo("accounts", "update");
    expect(update.payload).toEqual({ bank_number: "020137520" });
    expect(hasStep(update, "eq", "id", USD)).toBe(true);
    expect(hasStep(update, "eq", "user_id", "user")).toBe(true);
    expect(hasStep(update, "is", "bank_number", null)).toBe(true);
  });

  test("does not overwrite a remembered number, or reuse one already taken", async () => {
    mocks.numbers.mockResolvedValue({ [USD]: "004183366" });
    await saveImport([entry]);
    mocks.numbers.mockResolvedValue({ [KHR]: "020137520" });
    await saveImport([entry]);
    expect(db.callsTo("accounts", "update")).toHaveLength(0);
  });

  test("a database without the bank number column still saves", async () => {
    respond = (call) => (call.table === "accounts" ? { error: { message: "column does not exist", code: "42703" } } : undefined);
    expect(await saveImport([entry])).toEqual({ ok: true, data: { created: 1 } });
  });

  test("saved entries stay saved when the numbers cannot be remembered", async () => {
    mocks.numbers.mockRejectedValue(new Error("Could not load your bank account numbers."));
    expect(await saveImport([entry])).toEqual({ ok: true, data: { created: 1 } });
    expect(mocks.refresh).toHaveBeenCalledWith("/transactions");
  });

  test("an insert failure is reported and nothing is remembered", async () => {
    respond = (call) => (call.table === "transactions" ? { error: { message: "insert failed" } } : undefined);
    expect(await saveImport([entry])).toEqual({ ok: false, error: "insert failed" });
    expect(db.callsTo("accounts", "update")).toHaveLength(0);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  test("nothing to save is an error, not an empty success", async () => {
    expect(await saveImport([])).toEqual({ ok: false, error: "Tick at least one entry to add." });
  });

  test("records created_via as statement, persists REF# in notes, and ignores PGRST204 when remembering", async () => {
    respond = (call) => (call.table === "accounts" ? { error: { message: "schema cache", code: "PGRST204" } } : undefined);
    const stmtLine: ExtractedLine = {
      direction: "paid",
      counterparty: "NOODLE HOUSE",
      amount: "12.50",
      currency: "USD",
      accountNumber: "010203405",
      date: "2026-12-17",
      time: "19:43",
      categoryGuess: null,
      reference: "100FT00000000101",
    };
    expect(await saveImport([{ key: "s1", accountId: USD, categoryId: FOOD, line: stmtLine }], { source: "statement" }))
      .toEqual({ ok: true, data: { created: 1 } });
    const [insert] = db.callsTo("transactions", "insert");
    expect(insert.payload).toMatchObject([
      {
        created_via: "statement",
        account_id: USD,
        amount: -1250,
        notes: "NOODLE HOUSE · REF# 100FT00000000101",
      },
    ]);
    const [update] = db.callsTo("accounts", "update");
    expect(update.payload).toEqual({ bank_number: "010203405" });
  });

  test("does not bind a bank number when entries for that number disagree on which account to use", async () => {
    const USD2 = "22222222-2222-4333-8444-555555555555";
    mocks.accounts.mockResolvedValue([account(USD, "USD", "ABA USD"), account(USD2, "USD", "ABA Savings")]);
    const a: ExtractedLine = { ...line, accountNumber: "010203405" };
    const b: ExtractedLine = { ...line, accountNumber: "010203405", time: "19:50" };
    expect(
      await saveImport([
        { key: "k1", accountId: USD, categoryId: FOOD, line: a },
        { key: "k2", accountId: USD2, categoryId: FOOD, line: b },
      ]),
    ).toEqual({ ok: true, data: { created: 2 } });
    expect(db.callsTo("accounts", "update")).toHaveLength(0);
  });
});

describe("extractAndPrepareStatement", () => {
  function statementPdfFile(): File {
    const content = [
      "1 0 0 -1 0 842 cm",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 327 -50 Td (ACCOUNT STATEMENT) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 320 -191 Td (Account No.) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 500 -191 Td (010203405) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 320 -209 Td (Account Currency) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 526 -209 Td (USD) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 320 -227 Td (Bank SWIFT Code) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 498 -227 Td (ABAAKHPP) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 320 -285 Td (Opening Balance) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 496 -285 Td (100.00 USD) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 320 -300 Td (Total Money In) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 486 -300 Td (+ 0.00 USD) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 320 -315 Td (Total Money Out) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 491 -315 Td (- 28.60 USD) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 320 -330 Td (Ending Balance) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 496 -330 Td (71.40 USD) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 50 -408 Td (Date) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 120 -408 Td (Transaction Details) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 332 -408 Td (Money In) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 400 -408 Td (Money Out) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 512 -408 Td (Balance) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 50 -438 Td (Dec 17, 2026) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 120 -438 Td (PURCHASE AT NOODLE HOUSE ON Dec 17, 2026 07:43 PM REF# 100FT00001) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 336 -438 Td (0.00 USD) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 411 -438 Td (28.60 USD) Tj ET",
      "BT /F1 9 Tf 1 0 0 -1 0 0 Tm 502 -438 Td (71.40 USD) Tj ET",
    ].join("\n");
    const pdf = [
      "%PDF-1.4",
      "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj",
      "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj",
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>\nendobj",
      `4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj`,
      "%%EOF",
    ].join("\n");
    return new File([pdf], "statement.pdf", { type: "application/pdf" });
  }

  test("parses a PDF statement without requiring Groq, remembers matched numbers, and detects saved rows on re-import via REF#", async () => {
    mocks.configured.mockReturnValue(false);
    mocks.numbers.mockResolvedValue({ [USD]: "010203405" });
    const data = new FormData();
    data.set("statement", statementPdfFile());

    const first = await extractAndPrepareStatement(data);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.statement).toMatchObject({
      bank: "ABA Bank",
      accountNumber: "010203405",
      currency: "USD",
      reconciled: true,
      rememberedAccountId: USD,
      numberConflict: null,
      transactionCount: 1,
    });
    expect(first.data.drafts[0]).toMatchObject({
      accountId: USD,
      accountKnown: true,
      notes: "NOODLE HOUSE · REF# 100FT00001",
      amount: { minor: 2860, currency: "USD" },
      duplicate: false,
      include: true,
    });

    // Simulate saving that draft and re-importing the same PDF: REF# catches the duplicate.
    await saveImport(
      [{ key: first.data.drafts[0].key, accountId: USD, categoryId: FOOD, line: first.data.drafts[0].line }],
      { source: "statement" },
    );
    const savedRow = (db.callsTo("transactions", "insert")[0].payload as Array<Record<string, unknown>>)[0];
    mocks.candidates.mockResolvedValue([
      {
        id: "saved-1",
        accountId: savedRow.account_id,
        amount: savedRow.amount,
        occurredAt: "2026-12-18T00:00:00.000Z", // shifted timestamp; REF# must still match
        notes: savedRow.notes,
        createdVia: savedRow.created_via,
      },
    ]);

    const second = await extractAndPrepareStatement(data);
    expect(second.ok && second.data.drafts[0]).toMatchObject({
      duplicate: true,
      include: false,
    });
  });

  test("leaves accountId null when bank number is unrecognized, computes duplicateAccountIds, and flags other-currency conflicts", async () => {
    mocks.numbers.mockResolvedValue({ [KHR]: "010203405" });
    mocks.candidates.mockResolvedValue([
      {
        id: "dup-on-usd",
        accountId: USD,
        amount: -2860,
        occurredAt: "2026-12-17T12:43:00.000Z",
        notes: "NOODLE HOUSE · REF# 100FT00001",
        createdVia: "statement",
      },
    ]);
    const data = new FormData();
    data.set("statement", statementPdfFile());
    const result = await extractAndPrepareStatement(data);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.statement.rememberedAccountId).toBeNull();
    expect(result.data.statement.numberConflict).toBe("other_currency");
    expect(result.data.drafts[0]).toMatchObject({
      accountId: null,
      accountKnown: false,
      duplicate: false,
      duplicateAccountIds: [USD],
      problem: null,
    });
  });

  test("rejects non-PDF files and signed-out callers", async () => {
    const wrong = new FormData();
    wrong.set("statement", new File(["hello"], "note.txt", { type: "text/plain" }));
    expect(await extractAndPrepareStatement(wrong)).toEqual({ ok: false, error: "Choose a PDF statement file." });

    mocks.auth.mockRejectedValue(new Error("Sign in to continue."));
    const valid = new FormData();
    valid.set("statement", statementPdfFile());
    expect(await extractAndPrepareStatement(valid)).toEqual({ ok: false, error: "Sign in to continue." });
  });

  test("automatic update saves new rows for a linked account and skips them when already saved", async () => {
    mocks.numbers.mockResolvedValue({ [USD]: "010203405" });
    const data = new FormData();
    data.append("statements", statementPdfFile());

    const first = await updateStatementsAutomatically(data);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data).toMatchObject({ created: 1, alreadyAdded: 0, skipped: [] });
    expect(first.data.statements[0]).toMatchObject({ accountNumber: "010203405", added: 1, transactionCount: 1 });
    const [insert, adjustmentInsert] = db.callsTo("transactions", "insert");
    expect(insert.payload).toMatchObject([
      { created_via: "statement", account_id: USD, amount: -2860, notes: "NOODLE HOUSE · REF# 100FT00001" },
    ]);
    // The app account started at 0 and this batch's only row is 28.60 out, so
    // without a correction it would end at -28.60 instead of the statement's
    // 71.40: a visible adjustment at the period end closes exactly that gap.
    expect(first.data.adjustments).toEqual([
      { accountNumber: "010203405", currency: "USD", amount: { minor: 10000, currency: "USD" }, date: "2026-12-17" },
    ]);
    expect(adjustmentInsert.payload).toMatchObject([
      {
        created_via: "statement", account_id: USD, amount: 10000, type: "adjustment",
        notes: "Balance adjustment to match bank statement ending balance",
      },
    ]);
    expect((adjustmentInsert.payload as Array<Record<string, unknown>>)[0].occurred_at).toMatch(/^2026-12-17T16:59:59/);

    // Re-uploading adds nothing: the row matches by REF#, and the ending gap
    // is now zero because the adjustment itself counts toward the period end.
    mocks.accounts.mockResolvedValue([
      { ...account(USD, "USD", "ABA USD"), currentBalance: 7140 },
      account(KHR, "KHR", "ABA KHR"),
    ]);
    const savedRow = {
      id: "saved-1", accountId: USD, amount: -2860,
      occurredAt: "2026-12-18T00:00:00.000Z", notes: "NOODLE HOUSE · REF# 100FT00001", createdVia: "statement",
    };
    mocks.candidates.mockImplementation(async (from: Date) =>
      // The after-period query starts 2026-12-18 00:00 in Phnom Penh (17:00Z Dec 17).
      from.getTime() >= Date.parse("2026-12-17T17:00:00.000Z") ? [] : [savedRow],
    );
    const second = await updateStatementsAutomatically(data);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.data).toMatchObject({ created: 0, alreadyAdded: 1, adjustments: [] });
    expect(db.callsTo("transactions", "insert")).toHaveLength(2);
  });

  test("automatic update saves nothing for an unlinked account and says why", async () => {
    mocks.numbers.mockResolvedValue({});
    const data = new FormData();
    data.append("statements", statementPdfFile());

    const result = await updateStatementsAutomatically(data);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.created).toBe(0);
    expect(result.data.skipped[0].reason).toMatch(/not linked yet/);
    expect(db.callsTo("transactions", "insert")).toHaveLength(0);

    expect(await updateStatementsAutomatically(new FormData())).toEqual({
      ok: false,
      error: "Choose at least one PDF statement.",
    });
  });
});

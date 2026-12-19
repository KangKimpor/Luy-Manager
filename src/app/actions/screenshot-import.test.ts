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
import { extractAndPrepareScreenshot, extractScreenshot, prepareImport, saveImport } from "./screenshot-import";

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
});

import { beforeEach, describe, expect, test, vi } from "vitest";

import { type FakeCall, type FakeResponder, fakeSupabase, hasStep } from "@/test/fake-supabase";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), context: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUserId: mocks.auth }));
vi.mock("@/lib/data/client", () => ({ dataContext: mocks.context }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));

import {
  createAccount,
  createAccountsFromPresets,
  deleteAccount,
  setAccountActive,
  setMainAccount,
  updateAccount,
} from "./accounts";

const ID = "11111111-2222-4333-8444-555555555555";
const base = { name: "ABA Savings", type: "bank" as const, currency: "USD" as const };

let respond: FakeResponder;
let db: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  vi.clearAllMocks();
  respond = () => undefined;
  db = fakeSupabase((call) => respond(call));
  mocks.auth.mockResolvedValue("user");
  mocks.context.mockResolvedValue({ userId: "user", supabase: db.client });
});

/** Every owner-scoped write must carry the user filter, not lean on RLS alone. */
function expectOwned(call: FakeCall | undefined) {
  expect(call).toBeDefined();
  expect(hasStep(call!, "eq", "user_id", "user")).toBe(true);
  expect(hasStep(call!, "is", "deleted_at", null)).toBe(true);
}

describe("createAccount", () => {
  test("stores the opening balance in exact minor units, negative allowed", async () => {
    respond = () => ({ data: { id: ID } });
    expect(await createAccount({ ...base, type: "credit_card", openingBalance: "-250.50" })).toEqual({ ok: true, data: { id: ID } });
    expect(await createAccount({ ...base, currency: "KHR", openingBalance: "12,000.50" })).toMatchObject({ ok: true });
    expect(await createAccount({ ...base, openingBalance: "  " })).toMatchObject({ ok: true });

    const rows = db.callsTo("accounts", "insert").map((call) => call.payload);
    expect(rows).toMatchObject([
      { user_id: "user", opening_balance: -25050, currency: "USD", include_in_net_worth: true },
      { opening_balance: 1200050, currency: "KHR" },
      { opening_balance: 0 },
    ]);
    expect(mocks.refresh).toHaveBeenCalledWith("/accounts");
  });

  test("explains a duplicate name instead of echoing the constraint", async () => {
    respond = () => ({ error: { message: "duplicate key value violates unique constraint", code: "23505" } });
    expect(await createAccount(base)).toEqual({ ok: false, error: 'You already have an account called "ABA Savings".' });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  test("rejects invalid input and demo mode before writing", async () => {
    expect(await createAccount({ ...base, name: "  " })).toEqual({ ok: false, error: "Give the account a name." });
    expect(await createAccount({ ...base, openingBalance: "lots" })).toMatchObject({ ok: false });
    mocks.context.mockResolvedValue(null);
    expect(await createAccount(base)).toEqual({ ok: false, error: "Connect Supabase to create accounts." });
    expect(db.calls).toHaveLength(0);
  });

  test("an unauthenticated caller writes nothing", async () => {
    mocks.auth.mockRejectedValue(new Error("Sign in to continue."));
    expect(await createAccount(base)).toEqual({ ok: false, error: "Sign in to continue." });
    expect(db.calls).toHaveLength(0);
  });
});

describe("updateAccount", () => {
  test("refuses a currency change, since every stored amount is denominated in it", async () => {
    respond = () => ({ data: { currency: "KHR" } });
    const result = await updateAccount({ ...base, id: ID });
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.error).toContain("holds KHR");
    expect(db.callsTo("accounts", "update")).toHaveLength(0);
  });

  test("reads and writes only the caller's live account", async () => {
    respond = (call) => (call.action === "select" ? { data: { currency: "USD" } } : { data: [{ id: ID }] });
    expect(await updateAccount({ ...base, id: ID, openingBalance: "10" })).toEqual({ ok: true, data: { id: ID } });
    expectOwned(db.callsTo("accounts", "select")[0]);
    const update = db.callsTo("accounts", "update")[0];
    expectOwned(update);
    expect(update.payload).toMatchObject({ opening_balance: 1000 });
    expect(update.payload).not.toHaveProperty("currency");
  });

  test("reports a vanished account instead of a silent success", async () => {
    respond = (call) => (call.action === "select" ? { data: { currency: "USD" } } : { data: [] });
    expect(await updateAccount({ ...base, id: ID })).toEqual({ ok: false, error: "That account no longer exists." });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  test("a malformed id gives the schema's message, not a JSON dump", async () => {
    expect(await updateAccount({ ...base, id: "nope" })).toEqual({ ok: false, error: "That is not a valid id." });
  });

  test("normalizes and persists bankNumber, explains duplicates, and degrades cleanly before migration 0021", async () => {
    respond = (call) => (call.action === "select" ? { data: { currency: "USD" } } : { data: [{ id: ID }] });
    expect(await updateAccount({ ...base, id: ID, bankNumber: "010 203 405" })).toEqual({ ok: true, data: { id: ID } });
    expect(db.callsTo("accounts", "update")[0].payload).toMatchObject({ bank_number: "010203405" });

    expect(await updateAccount({ ...base, id: ID, bankNumber: "123" })).toEqual({
      ok: false,
      error: "Use 6 to 20 digits for a bank account number.",
    });

    respond = (call) =>
      call.action === "select"
        ? { data: { currency: "USD" } }
        : { error: { message: 'duplicate key value violates unique constraint "accounts_user_bank_number_key"', code: "23505" } };
    expect(await updateAccount({ ...base, id: ID, bankNumber: "010 203 405" })).toEqual({
      ok: false,
      error: "That bank account number is already linked to another account.",
    });

    // Pre-0021 database: create omits null bankNumber; update with null retries without bank_number on PGRST204.
    respond = (call) => (call.action === "insert" ? { data: { id: ID } } : undefined);
    expect(await createAccount({ ...base, bankNumber: null })).toEqual({ ok: true, data: { id: ID } });
    expect(db.callsTo("accounts", "insert").at(-1)?.payload).not.toHaveProperty("bank_number");

    respond = (call) => {
      if (call.action === "select") return { data: { currency: "USD" } };
      if (call.action === "update" && "bank_number" in (call.payload as Record<string, unknown>)) {
        return { error: { message: "Could not find the 'bank_number' column", code: "PGRST204" } };
      }
      return { data: [{ id: ID }] };
    };
    expect(await updateAccount({ ...base, id: ID, bankNumber: null })).toEqual({ ok: true, data: { id: ID } });
    expect(await updateAccount({ ...base, id: ID, bankNumber: "010 203 405" })).toEqual({
      ok: false,
      error: "Bank account numbers need a database update first.",
    });
  });
});

describe("setAccountActive", () => {
  test("is scoped to the caller and notices when nothing changed", async () => {
    respond = () => ({ data: [{ id: ID }] });
    expect(await setAccountActive(ID, false)).toEqual({ ok: true, data: undefined });
    const update = db.callsTo("accounts", "update")[0];
    expectOwned(update);
    expect(update.payload).toEqual({ is_active: false });

    respond = () => ({ data: [] });
    expect(await setAccountActive(ID, true)).toEqual({ ok: false, error: "That account no longer exists." });
    expect(await setAccountActive("nope", true)).toEqual({ ok: false, error: "That is not a valid id." });
  });
});

describe("setMainAccount", () => {
  test("names the missing migration rather than echoing Postgres", async () => {
    respond = () => ({ error: { message: 'column "is_main" does not exist', code: "42703" } });
    expect(await setMainAccount(ID, true)).toEqual({ ok: false, error: "Main accounts need a database update first." });
  });

  test("is filtered by owner and reports zero rows", async () => {
    respond = () => ({ data: [] });
    expect(await setMainAccount(ID, true)).toEqual({ ok: false, error: "That account no longer exists." });
    expectOwned(db.callsTo("accounts", "update")[0]);
  });
});

describe("deleteAccount", () => {
  test("refuses while transactions point at it, with the count", async () => {
    respond = () => ({ count: 1 });
    const one = await deleteAccount(ID);
    expect(!one.ok && one.error).toMatch(/^That account has 1 transaction recorded/);
    respond = () => ({ count: 3 });
    const many = await deleteAccount(ID);
    expect(!many.ok && many.error).toMatch(/^That account has 3 transactions recorded/);
    expect(db.callsTo("accounts", "update")).toHaveLength(0);
  });

  test("soft-deletes only the caller's account and reports zero rows", async () => {
    respond = (call) => (call.table === "transactions" ? { count: 0 } : { data: [{ id: ID }] });
    expect(await deleteAccount(ID)).toEqual({ ok: true, data: undefined });
    const update = db.callsTo("accounts", "update")[0];
    expectOwned(update);
    expect(update.payload).toHaveProperty("deleted_at");

    respond = (call) => (call.table === "transactions" ? { count: 0 } : { data: [] });
    expect(await deleteAccount(ID)).toEqual({ ok: false, error: "That account no longer exists." });
  });
});

describe("createAccountsFromPresets", () => {
  test("inserts every account in one statement with spaced sort orders", async () => {
    const result = await createAccountsFromPresets([base, { ...base, name: "Wallet", type: "cash", currency: "KHR" }]);
    expect(result).toEqual({ ok: true, data: { created: 2 } });
    const inserts = db.callsTo("accounts", "insert");
    expect(inserts).toHaveLength(1);
    expect(inserts[0].payload).toMatchObject([{ sort_order: 10 }, { sort_order: 20, currency: "KHR" }]);
  });

  test("one invalid account rejects the whole set before any write", async () => {
    expect(await createAccountsFromPresets([])).toEqual({ ok: false, error: "Pick at least one account to get started." });
    expect(await createAccountsFromPresets([base, { ...base, name: "" }])).toEqual({ ok: false, error: "Give the account a name." });
    expect(db.calls).toHaveLength(0);
  });
});

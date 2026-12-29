import { beforeEach, describe, expect, test, vi } from "vitest";

import { type FakeResponder, fakeSupabase, hasStep } from "@/test/fake-supabase";

const mocks = vi.hoisted(() => ({ context: vi.fn() }));
vi.mock("@/lib/data/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  dataContext: mocks.context,
}));

import { listAccountBankNumbers } from "./accounts";
import { listImportCandidates } from "./transactions";

let respond: FakeResponder;
let db: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  respond = () => undefined;
  db = fakeSupabase((call) => respond(call));
  mocks.context.mockResolvedValue({ userId: "user", supabase: db.client });
});

describe("listAccountBankNumbers", () => {
  test("maps each live owned account to its remembered digits", async () => {
    respond = () => ({ data: [{ id: "a", bank_number: "020137520" }, { id: "b", bank_number: null }] });
    expect(await listAccountBankNumbers()).toEqual({ a: "020137520" });
    const [call] = db.callsTo("accounts");
    expect(hasStep(call, "eq", "user_id", "user")).toBe(true);
    expect(hasStep(call, "is", "deleted_at", null)).toBe(true);
  });

  test("a database without migration 0021 just remembers nothing", async () => {
    respond = () => ({ error: { message: "column accounts.bank_number does not exist", code: "42703" } });
    expect(await listAccountBankNumbers()).toEqual({});
    respond = () => ({ error: { message: "Could not find the 'bank_number' column", code: "PGRST204" } });
    expect(await listAccountBankNumbers()).toEqual({});
  });

  test("demo mode remembers nothing", async () => {
    mocks.context.mockResolvedValue(null);
    expect(await listAccountBankNumbers()).toEqual({});
  });
});

describe("listImportCandidates", () => {
  test("reads the caller's live entries in the window, as candidates", async () => {
    respond = () => ({
      data: [{ id: "t", account_id: "a", amount: -2860, occurred_at: "2026-12-17T12:43:00+00:00", notes: "PURADAK CHICKEN" }],
    });
    const from = new Date("2026-12-16T00:00:00Z");
    const to = new Date("2026-12-19T00:00:00Z");
    expect(await listImportCandidates(from, to)).toEqual([
      { id: "t", accountId: "a", amount: -2860, occurredAt: "2026-12-17T12:43:00+00:00", notes: "PURADAK CHICKEN" },
    ]);
    const [call] = db.callsTo("transactions");
    expect(hasStep(call, "eq", "user_id", "user")).toBe(true);
    expect(hasStep(call, "is", "deleted_at", null)).toBe(true);
    expect(hasStep(call, "gte", "occurred_at", from.toISOString())).toBe(true);
    expect(hasStep(call, "lte", "occurred_at", to.toISOString())).toBe(true);
    expect(hasStep(call, "range", 0, 999)).toBe(true);
  });

  test("filters by accountIds when provided and paginates past 1000 rows", async () => {
    let page = 0;
    respond = () => {
      page += 1;
      if (page === 1) {
        return {
          data: Array.from({ length: 1000 }, (_, i) => ({
            id: `t-${i}`,
            account_id: "acct-1",
            amount: -100,
            occurred_at: "2026-12-17T12:00:00+00:00",
            notes: null,
          })),
        };
      }
      return {
        data: [{ id: "t-1000", account_id: "acct-1", amount: -200, occurred_at: "2026-12-16T12:00:00+00:00", notes: null }],
      };
    };
    const result = await listImportCandidates(new Date("2026-01-01T00:00:00Z"), new Date("2026-12-25T00:00:00Z"), ["acct-1"]);
    expect(result).toHaveLength(1001);
    const calls = db.callsTo("transactions");
    expect(calls).toHaveLength(2);
    expect(hasStep(calls[0], "in", "account_id", ["acct-1"])).toBe(true);
    expect(hasStep(calls[0], "range", 0, 999)).toBe(true);
    expect(hasStep(calls[1], "range", 1000, 1999)).toBe(true);
  });

  test("demo mode has nothing to collide with", async () => {
    mocks.context.mockResolvedValue(null);
    expect(await listImportCandidates(new Date(), new Date())).toEqual([]);
  });
});

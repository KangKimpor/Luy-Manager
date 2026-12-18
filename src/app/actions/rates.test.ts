import { beforeEach, describe, expect, test, vi } from "vitest";

import { type FakeResponder, fakeSupabase } from "@/test/fake-supabase";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), context: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUserId: mocks.auth }));
vi.mock("@/lib/data/client", () => ({ dataContext: mocks.context }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));

import { clearManualRate, setManualRate } from "./rates";

let respond: FakeResponder;
let db: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  vi.clearAllMocks();
  respond = () => undefined;
  db = fakeSupabase((call) => respond(call));
  mocks.auth.mockResolvedValue("user");
  mocks.context.mockResolvedValue({ userId: "user", supabase: db.client });
});

describe("setManualRate", () => {
  test("accepts the separators people type and writes through the RPC", async () => {
    expect(await setManualRate({ rate: " 4,100.5 ", asOf: "2026-12-18" })).toEqual({ ok: true, data: { rate: 4100.5, asOf: "2026-12-18" } });
    const [call] = db.callsTo("upsert_user_exchange_rate", "rpc");
    // No user id is sent: the function derives the owner from auth.uid().
    expect(call.payload).toEqual({ p_base: "USD", p_quote: "KHR", p_rate: 4100.5, p_as_of: "2026-12-18" });
    expect(mocks.refresh).toHaveBeenCalledWith("/settings");
  });

  test("refuses a rate outside the plausible band", async () => {
    const result = await setManualRate({ rate: "41000", asOf: "2026-12-18" });
    expect(!result.ok && result.error).toContain("outside the plausible");
    expect(db.calls).toHaveLength(0);
  });

  // Number() reads all of these, and each lands at 4,096 or 4,100: inside the
  // plausible band, so nothing downstream would catch the misread.
  test.each(["0x1000", "0b1000000000000", "0o10000", "4.1e3", "abc", "-4100", "Infinity"])(
    "refuses %s as a rate",
    async (rate) => {
      expect(await setManualRate({ rate, asOf: "2026-12-18" })).toEqual({ ok: false, error: "A rate has to be a positive number." });
      expect(db.calls).toHaveLength(0);
    },
  );

  test("reports a malformed date and demo mode plainly", async () => {
    expect(await setManualRate({ rate: "4100", asOf: "18/12/2026" })).toEqual({ ok: false, error: "Use a YYYY-MM-DD date." });
    mocks.context.mockResolvedValue(null);
    expect(await setManualRate({ rate: "4100", asOf: "2026-12-18" })).toEqual({ ok: false, error: "Connect Supabase to save your own rate." });
  });

  test("surfaces an RPC failure without revalidating", async () => {
    respond = () => ({ error: { message: "permission denied" } });
    expect(await setManualRate({ rate: "4100", asOf: "2026-12-18" })).toEqual({ ok: false, error: "permission denied" });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("clearManualRate", () => {
  test("deletes only the caller's override for that day", async () => {
    expect(await clearManualRate("2026-12-18")).toEqual({ ok: true, data: undefined });
    const [call] = db.callsTo("exchange_rates", "delete");
    expect(call.steps).toContainEqual(["match", { user_id: "user", base_currency: "USD", quote_currency: "KHR", as_of: "2026-12-18" }]);
  });

  test("a malformed date gives the schema's message, not a JSON dump", async () => {
    expect(await clearManualRate("yesterday")).toEqual({ ok: false, error: "Use a YYYY-MM-DD date." });
    expect(db.calls).toHaveLength(0);
  });
});

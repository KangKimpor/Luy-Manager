import { beforeEach, describe, expect, test, vi } from "vitest";

import { type FakeResponder, fakeSupabase } from "@/test/fake-supabase";

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    throw new Error("tests must inject a client");
  },
}));

import type { RateProvider } from "./provider";
import { describeSyncResult, syncUsdKhrRate } from "./sync";

const NOW = new Date("2026-12-18T03:00:00.000Z");

const stub = (rate: number, asOfDate = "2026-12-18"): RateProvider => ({
  id: "stub",
  label: "Stub",
  attribution: "Stub",
  url: "https://rates.invalid/usd",
  parse: () => ({ rate, asOfDate }),
}) as unknown as RateProvider;

const ok = (async () => new Response("{}", { status: 200 })) as typeof fetch;
const down = (async () => new Response("", { status: 503 })) as typeof fetch;

let respond: FakeResponder;
let db: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  respond = () => undefined;
  db = fakeSupabase((call) => respond(call));
});

const run = (fetchImpl: typeof fetch, providers = [stub(4100)]) =>
  syncUsdKhrRate({ client: db.client, now: NOW, fetchImpl, providers, timeoutMs: 50 });

describe("syncUsdKhrRate", () => {
  test("stores a new rate as the global figure and records the run", async () => {
    respond = (call) => (call.action === "rpc" ? { data: { action: "inserted", previous_rate: null } } : undefined);
    const result = await run(ok);

    expect(result).toMatchObject({ status: "inserted", asOfDate: "2026-12-18", providerId: "stub", previousRate: undefined });
    expect(db.callsTo("upsert_global_exchange_rate", "rpc")[0].payload).toEqual({
      p_base: "USD", p_quote: "KHR", p_rate: 4100, p_as_of: "2026-12-18", p_source: "api",
    });
    expect(db.callsTo("exchange_rate_sync_runs", "insert")[0].payload).toMatchObject({
      status: "inserted", provider_id: "stub", rate: 4100, as_of: "2026-12-18", error_message: null, ran_at: NOW.toISOString(),
    });
  });

  test("a correction reports the rate it replaced, read from numeric text", async () => {
    respond = (call) => (call.action === "rpc" ? { data: { action: "updated", previous_rate: "4095.50000000" } } : undefined);
    const result = await run(ok);
    expect(result).toMatchObject({ status: "updated", previousRate: 4095.5 });
    expect(describeSyncResult(result)).toBe("Rate updated: 4100 KHR per USD for 2026-12-18 from stub (was 4095.5).");
  });

  test("a provider failure records the stale rate users are still seeing", async () => {
    respond = (call) =>
      call.table === "exchange_rates"
        ? { data: { rate: "4080", base_currency: "USD", quote_currency: "KHR", as_of: "2026-12-11", source: "api", user_id: null } }
        : undefined;
    const result = await run(down);

    expect(result.status).toBe("failed");
    expect(result.fallback).toEqual({ rate: 4080, asOfDate: "2026-12-11", ageDays: 7 });
    expect(result.attempts).toMatchObject([{ providerId: "stub", ok: false }]);
    expect(db.callsTo("upsert_global_exchange_rate")).toHaveLength(0);
    expect(db.callsTo("exchange_rate_sync_runs", "insert")[0].payload).toMatchObject({
      status: "failed", fallback_rate: 4080, fallback_as_of: "2026-12-11", fallback_age_days: 7,
    });
    expect(describeSyncResult(result)).toContain("still serving 4080 from 2026-12-11 (7 days old)");
  });

  test("a failure with nothing stored says the built-in rate is in use", async () => {
    const result = await run(down);
    expect(result.fallback).toBeNull();
    expect(describeSyncResult(result)).toContain("using the built-in fallback");
  });

  test("a corrupt stored rate is not reported as the fallback", async () => {
    respond = (call) =>
      call.table === "exchange_rates"
        ? { data: { rate: "NaN", base_currency: "USD", quote_currency: "KHR", as_of: "2026-12-11", source: "api", user_id: null } }
        : undefined;
    expect((await run(down)).fallback).toBeNull();
  });

  test("an implausible provider figure never reaches the database", async () => {
    const result = await run(ok, [stub(41)]);
    expect(result.status).toBe("failed");
    expect(db.callsTo("upsert_global_exchange_rate")).toHaveLength(0);
  });

  test("a failed write is reported as a failure, naming the figure that was lost", async () => {
    respond = (call) => (call.action === "rpc" ? { error: { message: "permission denied" } } : undefined);
    const result = await run(ok);
    expect(result).toMatchObject({ status: "failed", error: "Fetched 4100 from stub but the write failed: permission denied" });
    expect(db.callsTo("exchange_rate_sync_runs", "insert")[0].payload).toMatchObject({ status: "failed" });
  });

  test("an audit-log failure does not undo a stored rate", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    respond = (call) =>
      call.action === "rpc" ? { data: { action: "inserted", previous_rate: null } } : { error: { message: "log table missing" } };
    expect((await run(ok)).status).toBe("inserted");
    expect(log).toHaveBeenCalledWith("exchange rate sync: could not record run", "log table missing");
  });
});

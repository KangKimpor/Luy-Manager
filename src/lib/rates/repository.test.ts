import { beforeEach, describe, expect, test, vi } from "vitest";

import { DEFAULT_RATE } from "@/lib/money";
import { type FakeResponder, fakeSupabase, hasStep } from "@/test/fake-supabase";

const mocks = vi.hoisted(() => ({ configured: vi.fn(), client: vi.fn() }));
vi.mock("@/lib/supabase/env", () => ({ isSupabaseConfigured: mocks.configured }));
vi.mock("@/lib/auth", () => ({ getServerClient: mocks.client }));

import {
  describeFreshness,
  listRateHistory,
  loadRateTable,
  loadUsdKhrRate,
  toExchangeRate,
} from "./repository";

const row = (as_of: string, rate: string | number, user_id: string | null = null) =>
  ({ rate, base_currency: "USD", quote_currency: "KHR", as_of, source: user_id ? "manual" : "api", user_id });

let respond: FakeResponder;
let db: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  respond = () => undefined;
  db = fakeSupabase((call) => respond(call));
  mocks.configured.mockReturnValue(true);
  mocks.client.mockResolvedValue(db.client);
});

describe("toExchangeRate", () => {
  test("reads numeric text and anchors the date at UTC midnight", () => {
    const rate = toExchangeRate(row("2026-12-18", "4100.25000000"));
    expect(rate.rate).toBe(4100.25);
    expect(rate.asOf.toISOString()).toBe("2026-12-18T00:00:00.000Z");
    expect(rate.source).toBe("api");
  });

  test.each(["NaN", "", "0", "-4100", "abc"])("rejects an unusable rate %j", (value) => {
    expect(() => toExchangeRate(row("2026-12-18", value))).toThrow(/unusable rate/);
  });

  test("rejects a currency the app does not model", () => {
    expect(() => toExchangeRate({ ...row("2026-12-18", 4100), quote_currency: "THB" })).toThrow(/quote currency/);
  });
});

describe("loadUsdKhrRate", () => {
  const asOf = new Date("2026-12-18T05:00:00.000Z");

  test("prefers the user's override over the published rate for the same day", async () => {
    respond = () => ({ data: [row("2026-12-18", 4100), row("2026-12-18", 4120, "user"), row("2026-12-17", 4090)] });
    const snapshot = await loadUsdKhrRate({ asOf });
    expect(snapshot).toMatchObject({ freshness: "fresh", ageDays: 0, isUserOverride: true });
    expect(snapshot.rate.rate).toBe(4120);
    expect(describeFreshness(snapshot)).toBe("your rate");
  });

  test("never reads a rate dated after the day being reported", async () => {
    respond = () => ({ data: [row("2026-12-18", 4100)] });
    await loadUsdKhrRate({ asOf, timezone: "Asia/Phnom_Penh" });
    expect(hasStep(db.callsTo("exchange_rates")[0], "lte", "as_of", "2026-12-18")).toBe(true);
  });

  test("calls out a stalled sync rather than presenting the figure as current", async () => {
    respond = () => ({ data: [row("2026-12-11", 4080)] });
    const snapshot = await loadUsdKhrRate({ asOf: new Date("2026-12-18T06:00:00.000Z") });
    expect(snapshot).toMatchObject({ freshness: "stale", ageDays: 7, isUserOverride: false });
    expect(describeFreshness(snapshot)).toBe("7 days old");
  });

  test("falls back honestly on a corrupt row, an error, no rows, or demo mode", async () => {
    respond = () => ({ data: [row("2026-12-18", "garbage")] });
    expect((await loadUsdKhrRate({ asOf: new Date("2026-12-18T07:00:00Z") })).freshness).toBe("fallback");
    respond = () => ({ error: { message: "offline" } });
    expect((await loadUsdKhrRate({ asOf: new Date("2026-12-18T08:00:00Z") })).freshness).toBe("fallback");
    respond = () => ({ data: [] });
    expect((await loadUsdKhrRate({ asOf: new Date("2026-12-18T09:00:00Z") })).freshness).toBe("fallback");
    mocks.configured.mockReturnValue(false);
    const demo = await loadUsdKhrRate({ asOf: new Date("2026-12-18T10:00:00Z") });
    expect(demo).toMatchObject({ freshness: "fallback", ageDays: null, rate: DEFAULT_RATE });
    expect(describeFreshness(demo)).toBe("built-in fallback rate");
  });
});

describe("loadRateTable", () => {
  test("skips a bad row instead of losing the whole table", async () => {
    respond = () => ({ data: [row("2026-12-01", 4050), row("2026-12-02", "bad"), row("2026-12-03", 4070)] });
    const table = await loadRateTable({ since: new Date("2026-12-01T00:00:00Z") });
    expect(table.rateAt(new Date("2026-12-02T12:00:00Z")).rate).toBe(4050);
    expect(table.rateAt(new Date("2026-12-04T12:00:00Z")).rate).toBe(4070);
  });

  test("uses the built-in rate when nothing usable is stored", async () => {
    respond = () => ({ data: [row("2026-12-02", "bad")] });
    const table = await loadRateTable({ since: new Date("2026-12-01T00:00:00Z") });
    expect(table.rateAt(new Date("2026-12-02T12:00:00Z")).rate).toBe(DEFAULT_RATE.rate);
  });
});

describe("listRateHistory", () => {
  test("drops unreadable rows and keeps nulls as nulls", async () => {
    respond = () => ({
      data: [
        { as_of: "2026-12-18", published_rate: "4100", your_rate: null, effective_rate: "4100", is_override: false },
        { as_of: "2026-12-17", published_rate: null, your_rate: "4120", effective_rate: "4120", is_override: true },
        { as_of: "2026-12-16", published_rate: "4090", your_rate: null, effective_rate: "oops", is_override: false },
      ],
    });
    expect(await listRateHistory()).toEqual([
      { asOf: "2026-12-18", publishedRate: 4100, yourRate: null, effectiveRate: 4100, isOverride: false },
      { asOf: "2026-12-17", publishedRate: null, yourRate: 4120, effectiveRate: 4120, isOverride: true },
    ]);
  });
});

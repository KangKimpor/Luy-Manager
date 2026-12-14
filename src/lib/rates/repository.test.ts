import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configured: vi.fn(() => true),
  getServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/env", () => ({ isSupabaseConfigured: mocks.configured }));
vi.mock("@/lib/auth", () => ({ getServerClient: mocks.getServerClient }));

import { loadUsdKhrRate } from "./repository";

function makeRateClient(rows: Array<Record<string, unknown>>) {
  const limit = vi.fn().mockResolvedValue({ data: rows, error: null });
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit,
  };
  const from = vi.fn(() => query);
  mocks.getServerClient.mockResolvedValue({ from });
  return { from, query, limit };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.configured.mockReturnValue(true);
});

test("prefers the user's override over the published global rate on the same day", async () => {
  const { query } = makeRateClient([
    {
      rate: "4065.0",
      base_currency: "USD",
      quote_currency: "KHR",
      as_of: "2026-07-10",
      source: "api",
      user_id: null,
    },
    {
      rate: "4120.0",
      base_currency: "USD",
      quote_currency: "KHR",
      as_of: "2026-07-10",
      source: "manual",
      user_id: "user-1",
    },
  ]);

  const snapshot = await loadUsdKhrRate({
    asOf: new Date("2026-07-10T10:00:00Z"),
    timezone: "Asia/Phnom_Penh",
  });

  expect(query.lte).toHaveBeenCalledWith("as_of", "2026-07-10");
  expect(snapshot.rate.rate).toBe(4120);
  expect(snapshot.isUserOverride).toBe(true);
  expect(snapshot.freshness).toBe("fresh");
});

test("falls back cleanly when Supabase is unconfigured", async () => {
  mocks.configured.mockReturnValue(false);
  const snapshot = await loadUsdKhrRate();
  expect(snapshot.freshness).toBe("fallback");
  expect(mocks.getServerClient).not.toHaveBeenCalled();
});

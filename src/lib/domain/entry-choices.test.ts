import { describe, expect, test } from "vitest";

import { quickAccounts, quickEntryAccounts } from "./entry-choices";
import type { AccountBalance } from "./types";

function account(id: string, overrides: Partial<AccountBalance> = {}): AccountBalance {
  return {
    accountId: id, userId: "user", name: id, institution: null, type: "bank", currency: "USD",
    icon: null, color: null, isActive: true, includeInNetWorth: true, sortOrder: 0,
    countsTowardNetWorth: true, currentBalance: 0, transactionCount: 0, lastActivityAt: null,
    ...overrides,
  };
}

describe("quickAccounts", () => {
  test("puts the selected account first, then the most recently used, capped at four", () => {
    const accounts = [
      account("old", { lastActivityAt: "2026-01-01T00:00:00Z" }),
      account("new", { lastActivityAt: "2026-12-01T00:00:00Z" }),
      account("idle-busy", { transactionCount: 9 }),
      account("idle", { sortOrder: 1 }),
      account("picked"),
    ];
    expect(quickAccounts(accounts, "picked").map((a) => a.accountId)).toEqual(["picked", "new", "old", "idle-busy"]);
  });

  test("does not reorder the caller's array", () => {
    const accounts = [account("a"), account("b", { lastActivityAt: "2026-12-01T00:00:00Z" })];
    quickAccounts(accounts, "a");
    expect(accounts.map((a) => a.accountId)).toEqual(["a", "b"]);
  });
});

describe("quickEntryAccounts", () => {
  test("offers one active account per currency, preferring ABA checking", () => {
    const accounts = [
      account("usd-other", { name: "Wing", lastActivityAt: "2026-12-10T00:00:00Z" }),
      account("usd-aba-savings", { name: "Savings", institution: "ABA" }),
      account("usd-aba-checking", { name: "ABA Checking" }),
      account("khr-cash", { name: "Wallet", currency: "KHR", type: "cash" }),
      account("khr-closed", { name: "ABA Checking KHR", currency: "KHR", isActive: false }),
    ];
    expect(quickEntryAccounts(accounts, "").map((a) => a.accountId)).toEqual(["usd-aba-checking", "khr-cash"]);
  });

  test("a word containing aba is not an ABA account", () => {
    const accounts = [
      account("abacus", { name: "Abacus Fund", lastActivityAt: "2026-01-01T00:00:00Z" }),
      account("wing", { name: "Wing", lastActivityAt: "2026-12-01T00:00:00Z" }),
    ];
    expect(quickEntryAccounts(accounts, "").map((a) => a.accountId)).toEqual(["wing"]);
  });

  test("omits a currency with no open account", () => {
    expect(quickEntryAccounts([account("a", { isActive: false })], "")).toEqual([]);
  });
});

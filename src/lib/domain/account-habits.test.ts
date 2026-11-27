import { expect, test } from "vitest";

import { DEMO_ACCOUNTS } from "@/lib/demo-data";
import { learnAccountHabits, NO_ACCOUNT_HABITS, rankAccounts, usualDestination } from "./account-habits";
import type { EntryHabitLine } from "./types";

function line(overrides: Partial<EntryHabitLine>): EntryHabitLine {
  return {
    type: "expense",
    amount: -500,
    currency: "USD",
    categoryId: null,
    notes: null,
    accountId: "acc-aba-usd",
    transferGroupId: null,
    ...overrides,
  };
}

function transfer(group: string, from: string, to: string): EntryHabitLine[] {
  return [
    line({ type: "transfer", amount: -1000, accountId: from, transferGroupId: group }),
    line({ type: "transfer", amount: 1000, accountId: to, transferGroupId: group }),
  ];
}

const ids = (accounts: readonly { accountId: string }[]) => accounts.map((account) => account.accountId);

test("the most used wallet for a role is offered first", () => {
  const habits = learnAccountHabits([
    line({ accountId: "acc-cash-khr", currency: "KHR" }),
    line({ accountId: "acc-cash-khr", currency: "KHR" }),
    line({ accountId: "acc-wing", currency: "KHR" }),
    line({ type: "income", amount: 90000, accountId: "acc-aba-usd" }),
  ]);

  expect(ids(rankAccounts(DEMO_ACCOUNTS, habits, "expense")).slice(0, 2)).toEqual(["acc-cash-khr", "acc-wing"]);
  expect(ids(rankAccounts(DEMO_ACCOUNTS, habits, "income"))[0]).toBe("acc-aba-usd");
});

test("recent use outweighs the same use long ago", () => {
  const habits = learnAccountHabits([
    ...Array.from({ length: 5 }, () => line({ accountId: "acc-cash-usd" })),
    ...Array.from({ length: 55 }, () => line({ type: "income", amount: 100 })),
    ...Array.from({ length: 8 }, () => line({ accountId: "acc-wing", currency: "KHR" })),
  ]);
  // Wing has more spending in total, but the recent spending is all cash.
  expect(ids(rankAccounts(DEMO_ACCOUNTS, habits, "expense"))[0]).toBe("acc-cash-usd");
});

test("ranking keeps every account and falls back to the person's own order", () => {
  const ranked = rankAccounts(DEMO_ACCOUNTS, NO_ACCOUNT_HABITS, "expense");
  expect(ranked).toHaveLength(DEMO_ACCOUNTS.length);
  expect(new Set(ids(ranked))).toEqual(new Set(ids(DEMO_ACCOUNTS)));
});

test("a transfer's legs teach both the source, the destination and the route", () => {
  const habits = learnAccountHabits([
    ...transfer("g1", "acc-aba-usd", "acc-cash-khr"),
    ...transfer("g2", "acc-aba-usd", "acc-cash-khr"),
    ...transfer("g3", "acc-aba-usd", "acc-savings"),
  ]);

  expect(ids(rankAccounts(DEMO_ACCOUNTS, habits, "from"))[0]).toBe("acc-aba-usd");
  expect(ids(rankAccounts(DEMO_ACCOUNTS, habits, "to"))[0]).toBe("acc-cash-khr");
  expect(habits.partners).toEqual({ "acc-aba-usd": "acc-cash-khr" });
  expect(usualDestination(DEMO_ACCOUNTS, habits, "acc-aba-usd")?.accountId).toBe("acc-cash-khr");
});

test("transfers never count as spending or income", () => {
  const habits = learnAccountHabits(transfer("g1", "acc-aba-usd", "acc-wing"));
  expect(habits.scores.expense).toEqual({});
  expect(habits.scores.income).toEqual({});
});

test("a destination is never the source, and with no habit it crosses currency", () => {
  const destination = usualDestination(DEMO_ACCOUNTS, NO_ACCOUNT_HABITS, "acc-aba-usd");
  expect(destination?.accountId).not.toBe("acc-aba-usd");
  expect(destination?.currency).toBe("KHR");
  // A learned partner that has since been closed is skipped rather than offered.
  const habits = learnAccountHabits(transfer("g1", "acc-aba-usd", "acc-gone"));
  expect(usualDestination(DEMO_ACCOUNTS, habits, "acc-aba-usd")?.accountId).not.toBe("acc-gone");
});

test("main accounts lead, ordered among themselves by use", () => {
  const habits = learnAccountHabits([
    line({ accountId: "acc-wing", currency: "KHR" }),
    line({ accountId: "acc-wing", currency: "KHR" }),
    line({ accountId: "acc-savings" }),
  ]);
  const ranked = ids(rankAccounts(DEMO_ACCOUNTS, habits, "expense", ["acc-card", "acc-savings"]));
  expect(ranked.slice(0, 3)).toEqual(["acc-savings", "acc-card", "acc-wing"]);
});

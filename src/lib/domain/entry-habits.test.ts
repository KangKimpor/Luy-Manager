import { expect, test } from "vitest";
import { DEMO_ACCOUNTS, DEMO_CATEGORIES, DEMO_TRANSACTIONS } from "@/lib/demo-data";
import { money } from "@/lib/money";
import type { Transaction } from "./types";
import { amountToRawString, countCategoryUsage, entryHabitKey, learnEntryHabits, mergeEntryHabits, resolveEntryHabit } from "./entry-habits";
import { quickEntryAccounts } from "./entry-choices";

function coffee(overrides: Partial<Transaction> = {}): Transaction {
  return { ...DEMO_TRANSACTIONS[0], type: "expense", currency: "KHR", amount: -600000,
    notes: "Coffee", categoryId: "cat-drinks", ...overrides };
}

test("learns a repeated exact bank amount and preserves the saved category and note", () => {
  expect(learnEntryHabits([coffee(), coffee(), coffee()], DEMO_CATEGORIES)).toEqual([
    { amount: { minor: 600000, currency: "KHR" }, type: "expense", categoryId: "cat-drinks", note: "Coffee" },
  ]);
  expect(learnEntryHabits([coffee({ amount: -999355 }), coffee({ amount: -999355 }), coffee({ amount: -999355 })], DEMO_CATEGORIES)[0].amount.minor).toBe(999355);
});

test("requires three examples and a clear majority, including entries without notes", () => {
  expect(learnEntryHabits([coffee(), coffee()], DEMO_CATEGORIES)).toEqual([]);
  expect(learnEntryHabits([coffee(), coffee(), coffee(), coffee({ notes: "Lunch", categoryId: "cat-food" })], DEMO_CATEGORIES)).toHaveLength(1);
  expect(learnEntryHabits([coffee(), coffee(), coffee(), coffee({ notes: null }), coffee({ notes: null })], DEMO_CATEGORIES)).toEqual([]);
});

test("keeps currencies and transaction types separate and ignores transfers", () => {
  const history = [coffee(), coffee(), coffee({ currency: "USD" }), coffee({ type: "income" }), coffee({ type: "transfer" })];
  expect(learnEntryHabits(history, DEMO_CATEGORIES)).toEqual([]);
});

test("recognizes case variants and resolves uncategorised coffee to Drinks", () => {
  expect(learnEntryHabits([coffee({ categoryId: null }), coffee({ notes: "coffee" }), coffee({ notes: " Coffee  " })], DEMO_CATEGORIES)).toHaveLength(1);
  expect(learnEntryHabits([coffee(), coffee(), coffee()], [])).toEqual([]);
});

test("resolves habit keys and formats amounts cleanly without floats", () => {
  const habits = learnEntryHabits([coffee(), coffee(), coffee()], DEMO_CATEGORIES);
  const key = entryHabitKey(habits[0]);
  expect(key).toBe("expense:KHR:600000");
  expect(resolveEntryHabit(habits, key)).toEqual(habits[0]);
  expect(resolveEntryHabit(habits, "expense:KHR:999")).toBeNull();
  expect(resolveEntryHabit(habits, undefined)).toBeNull();

  expect(amountToRawString(money(-600000, "KHR"))).toBe("6000");
  expect(amountToRawString(money(-123455, "KHR"))).toBe("1234.55");
  expect(amountToRawString(money(-350, "USD"))).toBe("3.50");
  expect(amountToRawString(money(50, "USD"))).toBe("0.50");
});

test("counts how often each category was picked and ignores transfers and uncategorised rows", () => {
  const history = [
    coffee(), coffee({ categoryId: "cat-food" }), coffee({ categoryId: "cat-food" }),
    coffee({ categoryId: null }), coffee({ type: "transfer", categoryId: "cat-drinks" }),
    coffee({ type: "income", categoryId: "cat-drinks" }),
  ];
  expect(countCategoryUsage(history)).toEqual({ "cat-drinks": 2, "cat-food": 2 });
});

test("quick entry offers ABA checking in both currencies ahead of savings or other wallets", () => {
  const usd = DEMO_ACCOUNTS.find(account => account.accountId === "acc-aba-usd")!;
  const khr = DEMO_ACCOUNTS.find(account => account.accountId === "acc-aba-khr")!;
  const savings = { ...usd, accountId: "savings", name: "ABA Savings", transactionCount: 1000 };
  expect(quickEntryAccounts([savings, { ...usd, name: "ABA Dollar Checking Accounts" }, { ...khr, name: "ABA Riel Checking Account" }], "savings").map(account => account.accountId)).toEqual([usd.accountId, khr.accountId]);
  expect(quickEntryAccounts([{ ...usd, isActive: false }, khr], usd.accountId).map(account => account.accountId)).toEqual([khr.accountId]);
  expect(quickEntryAccounts([], "")).toEqual([]);
});

test("pinned shortcuts lead the strip and replace a learned twin without duplicating it", () => {
  const coffee = { amount: money(600_000, "KHR"), type: "expense" as const, categoryId: "cat-drinks", note: "Coffee", accountId: "acc-cash-khr" };
  const learnedTwin = { ...coffee, accountId: undefined, note: "Iced coffee" };
  const other = { amount: money(250, "USD"), type: "expense" as const, categoryId: "cat-food", note: "Lunch" };

  const merged = mergeEntryHabits([coffee], [other, learnedTwin]);

  expect(merged).toEqual([coffee, other]);
  expect(merged[0].accountId).toBe("acc-cash-khr");
});

test("a pinned 6,000 riel coffee keys and keypads like a learned habit", () => {
  const coffee = { amount: money(600_000, "KHR"), type: "expense" as const, categoryId: "cat-drinks", note: "Coffee" };
  expect(entryHabitKey(coffee)).toBe("expense:KHR:600000");
  expect(amountToRawString(coffee.amount)).toBe("6000");
  expect(resolveEntryHabit(mergeEntryHabits([coffee], []), "expense:KHR:600000")).toEqual(coffee);
});

test("strips appended REF# tags so statement-imported repeats still learn an entry habit", () => {
  const rows = [
    { type: "expense" as const, amount: -600_000, currency: "KHR" as const, categoryId: "cat-drinks", notes: "COFFEE HOUSE · REF# 100FT001", accountId: "acc-aba-khr", transferGroupId: null },
    { type: "expense" as const, amount: -600_000, currency: "KHR" as const, categoryId: "cat-drinks", notes: "COFFEE HOUSE · REF# 100FT002", accountId: "acc-aba-khr", transferGroupId: null },
    { type: "expense" as const, amount: -600_000, currency: "KHR" as const, categoryId: "cat-drinks", notes: "COFFEE HOUSE · REF# 100FT003", accountId: "acc-aba-khr", transferGroupId: null },
  ];
  const learned = learnEntryHabits(rows, DEMO_CATEGORIES);
  expect(learned).toEqual([
    { amount: money(600_000, "KHR"), type: "expense", categoryId: "cat-drinks", note: "COFFEE HOUSE" },
  ]);
});

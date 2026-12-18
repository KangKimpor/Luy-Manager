import { describe, expect, test } from "vitest";
import { z } from "zod";

import {
  accountInputSchema,
  failureMessage,
  optionalTextSchema,
  parseMoney,
  parseRateText,
  transactionInputSchema,
  uuidSchema,
} from "./validation";

const ID = "11111111-2222-4333-8444-555555555555";

describe("failureMessage", () => {
  test("a thrown schema error yields its first readable message, not JSON", () => {
    const error = (() => {
      try {
        uuidSchema.parse("nope");
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(z.ZodError);
    expect(failureMessage(error)).toBe("That is not a valid id.");
  });

  test("passes plain errors through and never surfaces a non-error value", () => {
    expect(failureMessage(new Error("Sign in to continue."))).toBe("Sign in to continue.");
    expect(failureMessage("boom")).toBe("Something went wrong.");
    expect(failureMessage(undefined)).toBe("Something went wrong.");
  });
});

describe("parseRateText", () => {
  test.each([
    ["4100", 4100],
    ["4,100", 4100],
    [" 4 100.25 ", 4100.25],
  ])("reads %j as %d", (text, expected) => {
    expect(parseRateText(text)).toBe(expected);
  });

  test.each(["0x1000", "0b1000000000000", "0o10000", "4.1e3", "-4100", "4100.", ".5", "", "Infinity"])(
    "refuses %j",
    (text) => {
      expect(parseRateText(text)).toBeNaN();
    },
  );
});

describe("parseMoney", () => {
  test("bank riel keeps two decimals and separators are accepted", () => {
    expect(parseMoney("12,000.50", "KHR")).toEqual({ minor: 1200050, currency: "KHR" });
    expect(parseMoney("$5.25", "USD")).toEqual({ minor: 525, currency: "USD" });
  });

  test("an unreadable amount names what was typed", () => {
    expect(() => parseMoney("five", "USD")).toThrow('"five" is not an amount we can read.');
  });
});

describe("schemas", () => {
  test("blank optional text becomes null rather than an empty string", () => {
    expect(optionalTextSchema.parse("   ")).toBeNull();
    expect(optionalTextSchema.parse(" note ")).toBe("note");
  });

  test("a transaction cannot be a transfer, which needs two accounts", () => {
    const result = transactionInputSchema.safeParse({ accountId: ID, type: "transfer", amount: "5", currency: "USD" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toMatch(/Use the transfer action/);
  });

  test("caps tenders and splits so a forged request cannot fan out", () => {
    const tender = { amount: "1", currency: "USD" as const };
    const base = { accountId: ID, type: "expense" as const, amount: "5", currency: "USD" as const };
    expect(transactionInputSchema.safeParse({ ...base, tenders: Array(4).fill(tender) }).success).toBe(true);
    expect(transactionInputSchema.safeParse({ ...base, tenders: Array(5).fill(tender) }).success).toBe(false);
    const split = { categoryId: null, amount: "1" };
    expect(transactionInputSchema.safeParse({ ...base, splits: Array(21).fill(split) }).success).toBe(false);
  });

  test("amounts stay text, so no float parsing can sneak in", () => {
    const base = { accountId: ID, type: "expense" as const, currency: "USD" as const };
    expect(transactionInputSchema.safeParse({ ...base, amount: 5 }).success).toBe(false);
    expect(transactionInputSchema.safeParse({ ...base, amount: "1".repeat(25) }).success).toBe(false);
  });

  test("account names are trimmed and required", () => {
    expect(accountInputSchema.safeParse({ name: "  ", type: "bank", currency: "USD" }).error?.issues[0].message).toBe("Give the account a name.");
    expect(accountInputSchema.parse({ name: " ABA ", type: "bank", currency: "USD" }).name).toBe("ABA");
  });
});

/**
 * Input validation for server actions.
 *
 * Server actions are reachable by direct POST, not only through the forms that
 * call them, so every input is parsed rather than trusted. `zod` was already a
 * dependency and unused; this is what it was for.
 *
 * Amounts are validated as major-unit strings (what a person types) and turned
 * into `Money` by the money layer, never by a schema. Keeping the conversion in
 * one place is the whole reason `fromMajor` and `parseAmount` exist, and a
 * `z.coerce.number()` on a money field would quietly reintroduce float parsing.
 */

import { z } from "zod";

import { ACCOUNT_TYPES, BUDGET_PERIODS, TRANSACTION_TYPES } from "@/lib/domain/types";
import { CURRENCIES, type Money, parseAmount } from "@/lib/money";

export const currencySchema = z.enum(CURRENCIES);
export const accountTypeSchema = z.enum(ACCOUNT_TYPES);
export const transactionTypeSchema = z.enum(TRANSACTION_TYPES);
export const budgetPeriodSchema = z.enum(BUDGET_PERIODS);

export const uuidSchema = z.string().uuid("That is not a valid id.");

/**
 * A typed amount, as entered.
 *
 * Validated as text and converted with `parseAmount`, which handles the symbols
 * and separators people actually type ("$5.25", "12,000") and rounds half away
 * from zero. A numeric schema here would accept 5.005 and leave the rounding
 * decision to whatever happened to touch it next.
 */
export const amountTextSchema = z
  .string()
  .trim()
  .min(1, "Enter an amount.")
  .max(24, "That amount is too long to be real.");

/** Parse an entered amount into integer minor units, or fail with a clear message. */
export function parseMoney(
  input: string,
  currency: z.infer<typeof currencySchema>,
): Money {
  try {
    return parseAmount(input, currency);
  } catch {
    throw new Error(`"${input}" is not an amount we can read.`);
  }
}

/** A YYYY-MM-DD date from a date input. */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date.");

/** An optional free-text field: blank becomes null rather than an empty string. */
export const optionalTextSchema = z
  .string()
  .trim()
  .max(500, "That is too long.")
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

export const transactionInputSchema = z.object({
  accountId: uuidSchema,
  type: transactionTypeSchema.refine(
    (type) => type !== "transfer",
    "Use the transfer action for transfers; they need two accounts.",
  ),
  amount: amountTextSchema,
  currency: currencySchema,
  categoryId: uuidSchema.nullable().optional(),
  merchantId: uuidSchema.nullable().optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  notes: optionalTextSchema,
  location: optionalTextSchema,
  /**
   * The individual currencies handed over for one payment (PRD Section 7).
   * Optional, and when present it must reconcile to the transaction amount,
   * checked in the action, since that needs the exchange rate.
   */
  tenders: z
    .array(z.object({ amount: amountTextSchema, currency: currencySchema }))
    .max(4, "A single payment does not need more than four tenders.")
    .optional(),
  /** Category split (PRD Section 8). Must sum to the transaction amount. */
  splits: z
    .array(
      z.object({
        categoryId: uuidSchema.nullable(),
        amount: amountTextSchema,
        notes: optionalTextSchema,
      }),
    )
    .max(20, "That is a lot of splits.")
    .optional(),
});

export const transferInputSchema = z.object({
  fromAccountId: uuidSchema,
  toAccountId: uuidSchema,
  amount: amountTextSchema,
  /** What actually landed, when the user knows the bank's real rate. */
  receivedAmount: z.string().trim().optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  notes: optionalTextSchema,
});

export const accountInputSchema = z.object({
  name: z.string().trim().min(1, "Give the account a name.").max(60),
  institution: optionalTextSchema,
  type: accountTypeSchema,
  currency: currencySchema,
  /** Blank is treated as zero rather than rejected: most accounts start empty. */
  openingBalance: z.string().trim().max(24).optional(),
  /** Optional bank account number, stored digits-only to match screenshots and statements. */
  bankNumber: z
    .string()
    .trim()
    .max(30, "That account number is too long.")
    .nullable()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      const digits = value.replace(/[\s-]+/g, "");
      return digits === "" ? null : digits;
    })
    .refine(
      (value) => value === undefined || value === null || /^\d{6,20}$/.test(value),
      "Use 6 to 20 digits for a bank account number.",
    ),
  icon: optionalTextSchema,
  color: optionalTextSchema,
  includeInNetWorth: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

export const budgetInputSchema = z.object({
  categoryId: uuidSchema.nullable().optional(),
  name: optionalTextSchema,
  amount: amountTextSchema,
  currency: currencySchema,
  period: budgetPeriodSchema,
  startsOn: isoDateSchema.optional(),
  rollover: z.boolean().optional(),
  alertThreshold: z.number().min(0.01).max(1).optional(),
});

export const manualRateInputSchema = z.object({
  /** KHR per 1 USD, as typed. */
  rate: z
    .string()
    .trim()
    .min(1, "Enter a rate.")
    .max(16, "That rate is too long to be real."),
  asOf: isoDateSchema,
});

/**
 * Turn a validation failure into something a person can act on.
 *
 * zod's default message lists paths, which is right for a developer and unhelpful
 * on a form. The first problem is usually the only one worth reporting.
 */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "That input is not valid.";
}

/**
 * The message for an error caught at a server action boundary.
 *
 * A thrown `ZodError` (from `uuidSchema.parse(id)` and the like) has a `message`
 * that is the JSON of every issue, pattern regex included. Passed through as-is
 * it reached the form as a wall of JSON, with the readable message we wrote
 * buried inside it.
 */
export function failureMessage(error: unknown): string {
  if (error instanceof z.ZodError) return firstIssue(error);
  return error instanceof Error ? error.message : "Something went wrong.";
}

/**
 * Read a typed exchange rate, such as "4,100" or "4100.5".
 *
 * Plain decimal digits only. `Number()` also reads "0x1000", "0b1000000000000"
 * and "4.1e3", each of which lands near 4,100 riel: inside the plausibility
 * band, so nothing downstream would notice the misread. Returns NaN for
 * anything else so the caller reports it as unreadable.
 */
export function parseRateText(text: string): number {
  const digits = text.replace(/[\s,]/g, "");
  return /^\d+(\.\d+)?$/.test(digits) ? Number(digits) : Number.NaN;
}

/**
 * A screenshot line coming back from the browser for preparing or saving.
 *
 * It came from our own model call, but it has since been in the client, so it is
 * checked again here exactly as strictly as the model's answer was.
 */
export const extractedLineSchema = z.object({
  direction: z.enum(["paid", "received"]),
  counterparty: z.string().trim().min(1).max(120),
  amount: z.string().trim().min(1).max(24),
  currency: currencySchema,
  accountNumber: z.string().regex(/^\d{6,20}$/),
  date: isoDateSchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  dateHeader: z.enum(["today", "yesterday", "explicit"]).optional(),
  dateInferred: z.boolean().optional(),
  reference: z.string().trim().min(1).max(60).optional(),
  categoryGuess: z.string().trim().max(60).nullable(),
});

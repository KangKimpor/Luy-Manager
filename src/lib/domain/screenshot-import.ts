/**
 * Turning lines read from a bank screenshot into entries to review.
 *
 * Pure: the model call and every database read happen elsewhere, so the rules
 * that decide what gets saved (which account, which category, what is a
 * duplicate) are testable without either.
 */

import { calendarDate, calendarDateTimeToInstant } from "@/lib/calendar";
import { CURRENCY_META, type CurrencyCode, type Money, parseAmount } from "@/lib/money";

import { resolveCategory } from "./categories";
import type { AccountBalance, Category, EntryHabitLine } from "./types";

/**
 * The most one screenshot may weigh on its way to the server. A server action
 * takes 1 MB by default, and the multipart wrapper needs some of that.
 */
export const SCREENSHOT_MAX_BYTES = 900_000;

/** An existing ledger entry a screenshot line might repeat. */
export interface ImportCandidate {
  id: string;
  accountId: string;
  /** Signed minor units, as stored. */
  amount: number;
  occurredAt: string;
  notes: string | null;
  /** How the entry was made: "screenshot" for an earlier import. */
  createdVia?: string;
}

/** One transaction as the model read it off a screenshot. Every field is still text. */
export interface ExtractedLine {
  direction: "paid" | "received";
  /** The merchant paid, or the person money came from. */
  counterparty: string;
  /** As printed, e.g. "28.60" or "6,000.00". */
  amount: string;
  currency: CurrencyCode;
  /** Digits only, e.g. "020137520". */
  accountNumber: string;
  /** YYYY-MM-DD in the bank's local time. */
  date: string;
  /** HH:MM, 24-hour. */
  time: string;
  /** The model's pick from the user's own category names, if any. */
  categoryGuess: string | null;
}

export type CategorySource = "history" | "ai" | "keyword" | null;

export interface ImportDraft {
  /** Stable within one import; identical lines share it and are merged. */
  key: string;
  line: ExtractedLine;
  type: "expense" | "income";
  notes: string;
  occurredAt: string;
  /** Magnitude. Null when the amount could not be read. */
  amount: Money | null;
  accountId: string | null;
  /** True when the account came from a remembered bank number, not a fallback. */
  accountKnown: boolean;
  categoryId: string | null;
  categorySource: CategorySource;
  duplicate: boolean;
  /** Ticked in the review list. */
  include: boolean;
  problem: string | null;
}

export interface ImportContext {
  accounts: readonly AccountBalance[];
  bankNumbers: Readonly<Record<string, string>>;
  mainAccountIds: readonly string[];
  history: readonly EntryHabitLine[];
  categories: readonly Category[];
  ledger: readonly ImportCandidate[];
  timezone: string;
  now: Date;
}

/** A bank's own time can run a few minutes ahead of the server's clock. */
const FUTURE_GRACE_MS = 5 * 60_000;
/** A typed entry for the same payment is usually logged within minutes of it. */
const DUPLICATE_WINDOW_MS = 10 * 60_000;

/** Lowercase words only, without a leading "from", so a receipt matches its note. */
export function normalizeNote(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^from\s+/, "")
    .replace(/\s+/g, " ");
}

/**
 * Read a printed amount strictly.
 *
 * `parseAmount` treats every comma as a thousands separator, which is right for
 * typing and wrong for a misread: "7,15" would become 715.00. A bank prints
 * commas only between groups of three, so anything else is refused.
 */
function readAmount(text: string, currency: CurrencyCode): Money | null {
  const trimmed = text.trim();
  const decimals = CURRENCY_META[currency].decimals;
  const shape = new RegExp(`^(\\d{1,3}(,\\d{3})+|\\d+)(\\.\\d{1,${decimals}})?$`);
  if (!shape.test(trimmed)) return null;
  try {
    const amount = parseAmount(trimmed, currency);
    return amount.minor > 0 ? amount : null;
  } catch {
    return null;
  }
}

function typeOf(line: ExtractedLine): "expense" | "income" {
  return line.direction === "paid" ? "expense" : "income";
}

function sameDirection(entry: EntryHabitLine, type: "expense" | "income"): boolean {
  return type === "expense" ? entry.type === "expense" : entry.type === "income" || entry.type === "refund";
}

function chooseAccount(line: ExtractedLine, ctx: ImportContext): { accountId: string | null; known: boolean } {
  const open = ctx.accounts.filter((account) => account.isActive && account.currency === line.currency);
  const remembered = open.find((account) => ctx.bankNumbers[account.accountId] === line.accountNumber);
  if (remembered) return { accountId: remembered.accountId, known: true };

  const main = ctx.mainAccountIds.map((id) => open.find((account) => account.accountId === id)).find(Boolean);
  const fallback = main ?? [...open].sort((a, b) => b.transactionCount - a.transactionCount || a.sortOrder - b.sortOrder)[0];
  return { accountId: fallback?.accountId ?? null, known: false };
}

function chooseCategory(
  line: ExtractedLine,
  notes: string,
  type: "expense" | "income",
  ctx: ImportContext,
): { categoryId: string | null; categorySource: CategorySource } {
  const needle = normalizeNote(notes);
  const counts = new Map<string, number>();
  for (const entry of ctx.history) {
    if (!entry.categoryId || !entry.notes || !sameDirection(entry, type)) continue;
    if (normalizeNote(entry.notes) === needle) counts.set(entry.categoryId, (counts.get(entry.categoryId) ?? 0) + 1);
  }
  const fromHistory = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (fromHistory) return { categoryId: fromHistory[0], categorySource: "history" };

  const eligible = ctx.categories.filter((category) => category.appliesTo.includes(type));
  const guess = line.categoryGuess?.trim().toLowerCase();
  const guessed = guess ? eligible.find((category) => category.name.toLowerCase() === guess) : undefined;
  if (guessed) return { categoryId: guessed.id, categorySource: "ai" };

  const keyword = resolveCategory(eligible, line.counterparty);
  if (keyword) return { categoryId: keyword.id, categorySource: "keyword" };

  return { categoryId: null, categorySource: null };
}

function isInLedger(
  accountId: string,
  signedMinor: number,
  occurredAt: Date,
  notes: string,
  ctx: ImportContext,
): boolean {
  const day = calendarDate(occurredAt, ctx.timezone);
  const note = normalizeNote(notes);
  return ctx.ledger.some((entry) => {
    if (entry.accountId !== accountId || entry.amount !== signedMinor) return false;
    const at = new Date(entry.occurredAt);
    if (Math.abs(at.getTime() - occurredAt.getTime()) <= DUPLICATE_WINDOW_MS) {
      // An earlier import names its payer exactly, so a different name there is
      // a different person paying the same amount. A hand-typed note proves nothing.
      const otherPayer = entry.createdVia === "screenshot" && entry.notes !== null && normalizeNote(entry.notes) !== note;
      return !otherPayer;
    }
    return calendarDate(at, ctx.timezone) === day && entry.notes !== null && normalizeNote(entry.notes) === note;
  });
}

/** Review drafts for every distinct line, in the order the lines arrived. */
export function buildImportDrafts(lines: readonly ExtractedLine[], ctx: ImportContext): ImportDraft[] {
  const seen = new Set<string>();
  const drafts: ImportDraft[] = [];

  for (const line of lines) {
    const key = [line.direction, line.accountNumber, line.currency, line.amount.trim(), line.date, line.time, normalizeNote(line.counterparty)].join("|");
    if (seen.has(key)) continue;
    seen.add(key);

    const type = typeOf(line);
    const notes = line.direction === "paid" ? line.counterparty.trim() : `From ${line.counterparty.trim()}`;
    const amount = readAmount(line.amount, line.currency);
    const { accountId, known } = chooseAccount(line, ctx);
    const category = chooseCategory(line, notes, type, ctx);

    let problem: string | null = null;
    let occurredAt = "";
    try {
      const instant = calendarDateTimeToInstant(`${line.date}T${line.time}`, ctx.timezone);
      occurredAt = instant.toISOString();
      if (instant.getTime() > ctx.now.getTime() + FUTURE_GRACE_MS) problem = "That date is in the future.";
    } catch {
      problem = "The date or time on this line could not be read.";
    }
    if (!amount) problem ??= `Could not read the amount "${line.amount}".`;
    if (!accountId) problem ??= `Add a ${line.currency} account first.`;

    const duplicate = !problem && amount !== null && accountId !== null &&
      isInLedger(accountId, type === "expense" ? -amount.minor : amount.minor, new Date(occurredAt), notes, ctx);

    drafts.push({
      key,
      line,
      type,
      notes,
      occurredAt,
      amount,
      accountId,
      accountKnown: known,
      ...category,
      duplicate,
      include: !problem && !duplicate,
      problem,
    });
  }

  return drafts;
}

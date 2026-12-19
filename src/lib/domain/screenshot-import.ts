/**
 * Turning lines read from a bank screenshot into entries to review.
 *
 * Pure: the model call and every database read happen elsewhere, so the rules
 * that decide what gets saved (which account, which category, what is a
 * duplicate) are testable without either.
 */

import { calendarDate, calendarDateTimeToInstant, shiftCalendarDate } from "@/lib/calendar";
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

export type DateHeaderKind = "today" | "yesterday" | "explicit";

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
  /** Whether the card sat under a relative header ("TODAY"/"YESTERDAY") or an explicit date. */
  dateHeader?: DateHeaderKind;
  /** True when a relative header was shifted back because its clock time was in the future. */
  dateInferred?: boolean;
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

const AMOUNT_SHAPES = new Map<number, RegExp>();

function amountShapeFor(decimals: number): RegExp {
  let shape = AMOUNT_SHAPES.get(decimals);
  if (!shape) {
    shape = new RegExp(`^(\\d{1,3}(,\\d{3})+|\\d+)(\\.\\d{1,${decimals}})?$`);
    AMOUNT_SHAPES.set(decimals, shape);
  }
  return shape;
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
  if (!amountShapeFor(decimals).test(trimmed)) return null;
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

interface CurrencyAccountIndex {
  readonly byBankNumber: Map<string, string>;
  readonly fallbackAccountId: string | null;
}

interface IndexedCandidate {
  readonly entry: ImportCandidate;
  readonly ms: number;
  normNote?: string;
  day?: string;
}

interface PreparedImportIndex {
  readonly accountsByCurrency: Map<CurrencyCode, CurrencyAccountIndex>;
  readonly historyWinners: Record<"expense" | "income", Map<string, string>>;
  readonly eligibleCategories: Record<"expense" | "income", Category[]>;
  readonly categoryByLowerName: Record<"expense" | "income", Map<string, Category>>;
  readonly ledgerByKey: Map<string, IndexedCandidate[]>;
}

function prepareImportIndex(ctx: ImportContext): PreparedImportIndex {
  const openByCurrency = new Map<CurrencyCode, AccountBalance[]>();
  for (const account of ctx.accounts) {
    if (!account.isActive) continue;
    let list = openByCurrency.get(account.currency);
    if (!list) {
      list = [];
      openByCurrency.set(account.currency, list);
    }
    list.push(account);
  }

  const accountsByCurrency = new Map<CurrencyCode, CurrencyAccountIndex>();
  for (const [currency, open] of openByCurrency) {
    const byBankNumber = new Map<string, string>();
    const openById = new Map<string, AccountBalance>();
    for (const account of open) {
      openById.set(account.accountId, account);
      const bankNumber = ctx.bankNumbers[account.accountId];
      if (bankNumber && !byBankNumber.has(bankNumber)) {
        byBankNumber.set(bankNumber, account.accountId);
      }
    }

    let fallbackAccountId: string | null = null;
    for (const id of ctx.mainAccountIds) {
      if (openById.has(id)) {
        fallbackAccountId = id;
        break;
      }
    }
    if (fallbackAccountId === null && open.length > 0) {
      let best = open[0];
      for (let i = 1; i < open.length; i += 1) {
        const candidate = open[i];
        if (
          candidate.transactionCount > best.transactionCount ||
          (candidate.transactionCount === best.transactionCount && candidate.sortOrder < best.sortOrder)
        ) {
          best = candidate;
        }
      }
      fallbackAccountId = best.accountId;
    }

    accountsByCurrency.set(currency, { byBankNumber, fallbackAccountId });
  }

  // Normalize each history note once instead of per screenshot line.
  const historyCounts: Record<"expense" | "income", Map<string, Map<string, number>>> = {
    expense: new Map(),
    income: new Map(),
  };
  for (const entry of ctx.history) {
    if (!entry.categoryId || !entry.notes) continue;
    const type: "expense" | "income" | null = sameDirection(entry, "expense")
      ? "expense"
      : sameDirection(entry, "income")
        ? "income"
        : null;
    if (!type) continue;
    const noteKey = normalizeNote(entry.notes);
    const byNote = historyCounts[type];
    let counts = byNote.get(noteKey);
    if (!counts) {
      counts = new Map();
      byNote.set(noteKey, counts);
    }
    counts.set(entry.categoryId, (counts.get(entry.categoryId) ?? 0) + 1);
  }

  const historyWinners: Record<"expense" | "income", Map<string, string>> = {
    expense: new Map(),
    income: new Map(),
  };
  for (const type of ["expense", "income"] as const) {
    for (const [noteKey, counts] of historyCounts[type]) {
      let bestId: string | null = null;
      let bestCount = -1;
      for (const [categoryId, count] of counts) {
        if (count > bestCount) {
          bestCount = count;
          bestId = categoryId;
        }
      }
      if (bestId !== null) historyWinners[type].set(noteKey, bestId);
    }
  }

  const eligibleCategories: Record<"expense" | "income", Category[]> = { expense: [], income: [] };
  const categoryByLowerName: Record<"expense" | "income", Map<string, Category>> = {
    expense: new Map(),
    income: new Map(),
  };
  for (const category of ctx.categories) {
    const lower = category.name.toLowerCase();
    for (const type of ["expense", "income"] as const) {
      if (category.appliesTo.includes(type)) {
        eligibleCategories[type].push(category);
        if (!categoryByLowerName[type].has(lower)) {
          categoryByLowerName[type].set(lower, category);
        }
      }
    }
  }

  const ledgerByKey = new Map<string, IndexedCandidate[]>();
  for (const entry of ctx.ledger) {
    const key = `${entry.accountId}\0${entry.amount}`;
    const item: IndexedCandidate = { entry, ms: Date.parse(entry.occurredAt) };
    const list = ledgerByKey.get(key);
    if (list) list.push(item);
    else ledgerByKey.set(key, [item]);
  }

  return {
    accountsByCurrency,
    historyWinners,
    eligibleCategories,
    categoryByLowerName,
    ledgerByKey,
  };
}

function chooseAccount(line: ExtractedLine, index: PreparedImportIndex): { accountId: string | null; known: boolean } {
  const bucket = index.accountsByCurrency.get(line.currency);
  if (!bucket) return { accountId: null, known: false };
  const remembered = bucket.byBankNumber.get(line.accountNumber);
  if (remembered) return { accountId: remembered, known: true };
  return { accountId: bucket.fallbackAccountId, known: false };
}

function chooseCategory(
  line: ExtractedLine,
  normalizedNote: string,
  type: "expense" | "income",
  index: PreparedImportIndex,
): { categoryId: string | null; categorySource: CategorySource } {
  const fromHistory = index.historyWinners[type].get(normalizedNote);
  if (fromHistory) return { categoryId: fromHistory, categorySource: "history" };

  const guess = line.categoryGuess?.trim().toLowerCase();
  const guessed = guess ? index.categoryByLowerName[type].get(guess) : undefined;
  if (guessed) return { categoryId: guessed.id, categorySource: "ai" };

  const keyword = resolveCategory(index.eligibleCategories[type], line.counterparty);
  if (keyword) return { categoryId: keyword.id, categorySource: "keyword" };

  return { categoryId: null, categorySource: null };
}

function isInLedger(
  accountId: string,
  signedMinor: number,
  occurredAt: Date,
  normalizedNote: string,
  timezone: string,
  index: PreparedImportIndex,
): boolean {
  const candidates = index.ledgerByKey.get(`${accountId}\0${signedMinor}`);
  if (!candidates) return false;

  const occurredMs = occurredAt.getTime();
  let lineDay: string | undefined;

  for (const candidate of candidates) {
    const { entry } = candidate;
    if (Math.abs(candidate.ms - occurredMs) <= DUPLICATE_WINDOW_MS) {
      // An earlier import names its payer exactly, so a different name there is
      // a different person paying the same amount. A hand-typed note proves nothing.
      if (entry.createdVia === "screenshot" && entry.notes !== null) {
        candidate.normNote ??= normalizeNote(entry.notes);
        if (candidate.normNote !== normalizedNote) continue;
      }
      return true;
    }
    if (entry.notes === null) continue;
    candidate.normNote ??= normalizeNote(entry.notes);
    if (candidate.normNote !== normalizedNote) continue;
    lineDay ??= calendarDate(occurredAt, timezone);
    candidate.day ??= calendarDate(new Date(candidate.ms), timezone);
    if (candidate.day === lineDay) return true;
  }
  return false;
}

/**
 * Resolve relative ("TODAY" / "YESTERDAY") dates on one screenshot when the
 * screenshot was captured on an earlier day than it was uploaded.
 *
 * For example, a screenshot taken on 18 Dec shows "TODAY" above 11:29 AM cards.
 * Uploaded on 19 Dec at 09:25 AM without capture metadata, those cards land at
 * 19 Dec 11:29 (in the future). Shifting the screenshot's relative headers back
 * one day puts them on 18 Dec while keeping explicit date headers untouched.
 */
export function resolveRelativeDates(
  lines: readonly ExtractedLine[],
  timezone: string,
  now: Date,
): ExtractedLine[] {
  const hasRelativeFuture = lines.some((line) => {
    if (line.dateHeader !== "today" && line.dateHeader !== "yesterday") return false;
    try {
      const instant = calendarDateTimeToInstant(`${line.date}T${line.time}`, timezone);
      return instant.getTime() > now.getTime() + FUTURE_GRACE_MS;
    } catch {
      return false;
    }
  });
  if (!hasRelativeFuture) return [...lines];

  // Do not shift a "TODAY" card earlier than an explicit date header on the same screenshot.
  let newestExplicit: string | null = null;
  for (const line of lines) {
    if (line.dateHeader === "explicit" && (!newestExplicit || line.date > newestExplicit)) {
      newestExplicit = line.date;
    }
  }

  const shifted: ExtractedLine[] = [];
  for (const line of lines) {
    if (line.dateHeader !== "today" && line.dateHeader !== "yesterday") {
      shifted.push(line);
      continue;
    }
    try {
      const earlier = shiftCalendarDate(line.date, -1);
      if (line.dateHeader === "today" && newestExplicit && earlier < newestExplicit) {
        return [...lines];
      }
      shifted.push({ ...line, date: earlier, dateInferred: true });
    } catch {
      return [...lines];
    }
  }
  return shifted;
}

/** Review drafts for every distinct line, in the order the lines arrived. */
export function buildImportDrafts(lines: readonly ExtractedLine[], ctx: ImportContext): ImportDraft[] {
  const index = prepareImportIndex(ctx);
  const seen = new Set<string>();
  const drafts: ImportDraft[] = [];

  for (const line of lines) {
    const normalizedCounterparty = normalizeNote(line.counterparty);
    const key = [line.direction, line.accountNumber, line.currency, line.amount.trim(), line.date, line.time, normalizedCounterparty].join("|");
    if (seen.has(key)) continue;
    seen.add(key);

    const type = typeOf(line);
    const notes = line.direction === "paid" ? line.counterparty.trim() : `From ${line.counterparty.trim()}`;
    const normalizedNote = line.direction === "paid" ? normalizedCounterparty : normalizeNote(notes);
    const amount = readAmount(line.amount, line.currency);
    const { accountId, known } = chooseAccount(line, index);
    const category = chooseCategory(line, normalizedNote, type, index);

    let problem: string | null = null;
    let occurredAt = "";
    let occurredDate: Date | null = null;
    try {
      const instant = calendarDateTimeToInstant(`${line.date}T${line.time}`, ctx.timezone);
      occurredDate = instant;
      occurredAt = instant.toISOString();
      if (instant.getTime() > ctx.now.getTime() + FUTURE_GRACE_MS) problem = "That date is in the future.";
    } catch {
      problem = "The date or time on this line could not be read.";
    }
    if (!amount) problem ??= `Could not read the amount "${line.amount}".`;
    if (!accountId) problem ??= `Add a ${line.currency} account first.`;

    const duplicate = !problem && amount !== null && accountId !== null && occurredDate !== null &&
      isInLedger(accountId, type === "expense" ? -amount.minor : amount.minor, occurredDate, normalizedNote, ctx.timezone, index);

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

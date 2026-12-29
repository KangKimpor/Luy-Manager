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
  /** Optional bank reference id (e.g. ABA REF# 100FT...) from a PDF statement. */
  reference?: string;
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
  /** Eligible account ids on which this line matches an existing ledger entry. */
  duplicateAccountIds?: string[];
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

/** Remove appended bank reference tags (e.g. " · REF# 100FT...") while preserving the merchant/payer label. */
export function stripBankReference(text: string): string {
  return text
    .replace(/(?:^|\s)[·.]?\s*\b(?:ref|rrn)#\s*[a-z0-9-]+(?![a-z0-9-])/gi, " ")
    .replace(/\s*[·.]+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lowercase words only, without a leading "from" or trailing REF# tag, so a receipt matches its note. */
export function normalizeNote(text: string): string {
  return stripBankReference(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^from\s+/, "")
    .replace(/\s+/g, " ");
}

/** Extract whole-token REF#/RRN# references from a ledger note, lowercased. */
export function extractNoteReferences(text: string): string[] {
  const refs: string[] = [];
  for (const match of text.matchAll(/\b(?:ref|rrn)#\s*([a-z0-9-]+)(?![a-z0-9-])/gi)) {
    refs.push(match[1].toLowerCase());
  }
  return refs;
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
  readonly accountIds: string[];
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
  readonly ledgerByAccountRef: Map<string, IndexedCandidate[]>;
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

    accountsByCurrency.set(currency, {
      accountIds: open.map((account) => account.accountId),
      byBankNumber,
      fallbackAccountId,
    });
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
  const ledgerByAccountRef = new Map<string, IndexedCandidate[]>();
  for (const entry of ctx.ledger) {
    const key = `${entry.accountId}\0${entry.amount}`;
    const item: IndexedCandidate = { entry, ms: Date.parse(entry.occurredAt) };
    const list = ledgerByKey.get(key);
    if (list) list.push(item);
    else ledgerByKey.set(key, [item]);

    if (entry.notes) {
      for (const ref of extractNoteReferences(entry.notes)) {
        // Pair reference with signed amount so a fee and principal sharing one REF# never collide.
        const refKey = `${entry.accountId}\0${entry.amount}\0${ref}`;
        const refList = ledgerByAccountRef.get(refKey);
        if (refList) refList.push(item);
        else ledgerByAccountRef.set(refKey, [item]);
      }
    }
  }

  return {
    accountsByCurrency,
    historyWinners,
    eligibleCategories,
    categoryByLowerName,
    ledgerByKey,
    ledgerByAccountRef,
  };
}

function chooseAccount(
  line: ExtractedLine,
  index: PreparedImportIndex,
  requireKnownAccount: boolean,
): { accountId: string | null; known: boolean; hasEligibleAccount: boolean } {
  const bucket = index.accountsByCurrency.get(line.currency);
  if (!bucket) return { accountId: null, known: false, hasEligibleAccount: false };
  const remembered = bucket.byBankNumber.get(line.accountNumber);
  if (remembered) return { accountId: remembered, known: true, hasEligibleAccount: true };
  if (requireKnownAccount) return { accountId: null, known: false, hasEligibleAccount: true };
  return { accountId: bucket.fallbackAccountId, known: false, hasEligibleAccount: true };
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

function matchInLedger(
  accountId: string,
  signedMinor: number,
  occurredAt: Date,
  normalizedNote: string,
  reference: string | undefined,
  timezone: string,
  index: PreparedImportIndex,
  consumedIds: Set<string>,
): boolean {
  const normRef = reference?.trim().toLowerCase();
  if (normRef) {
    const refMatches = index.ledgerByAccountRef.get(`${accountId}\0${signedMinor}\0${normRef}`);
    if (refMatches) {
      const hit = refMatches.find((candidate) => !consumedIds.has(candidate.entry.id));
      if (hit) {
        consumedIds.add(hit.entry.id);
        return true;
      }
    }
  }

  const candidates = index.ledgerByKey.get(`${accountId}\0${signedMinor}`);
  if (!candidates) return false;

  const occurredMs = occurredAt.getTime();
  let lineDay: string | undefined;

  for (const candidate of candidates) {
    if (consumedIds.has(candidate.entry.id)) continue;
    const { entry } = candidate;
    if (Math.abs(candidate.ms - occurredMs) <= DUPLICATE_WINDOW_MS) {
      // An earlier import names its payer exactly, so a different name there is
      // a different person paying the same amount. A hand-typed note proves nothing.
      if ((entry.createdVia === "screenshot" || entry.createdVia === "statement") && entry.notes !== null) {
        candidate.normNote ??= normalizeNote(entry.notes);
        if (candidate.normNote !== normalizedNote) continue;
      }
      consumedIds.add(entry.id);
      return true;
    }
    if (entry.notes === null) continue;
    candidate.normNote ??= normalizeNote(entry.notes);
    if (candidate.normNote !== normalizedNote) continue;
    lineDay ??= calendarDate(occurredAt, timezone);
    candidate.day ??= calendarDate(new Date(candidate.ms), timezone);
    if (candidate.day === lineDay) {
      consumedIds.add(entry.id);
      return true;
    }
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

export interface BuildImportDraftsOptions {
  /** Keep every row (even identical same-minute statement lines without a REF#). */
  preserveAllLines?: boolean;
  /** Do not fall back to another account when a bank account number is unrecognized. */
  requireKnownAccount?: boolean;
}

/** Review drafts for every distinct line (or every row for statements), in arrival order. */
export function buildImportDrafts(
  lines: readonly ExtractedLine[],
  ctx: ImportContext,
  options: BuildImportDraftsOptions = {},
): ImportDraft[] {
  const index = prepareImportIndex(ctx);
  const seen = new Map<string, number>();
  const consumedByAccount = new Map<string, Set<string>>();
  const consumedSetFor = (id: string): Set<string> => {
    let set = consumedByAccount.get(id);
    if (!set) {
      set = new Set();
      consumedByAccount.set(id, set);
    }
    return set;
  };
  const drafts: ImportDraft[] = [];

  for (const line of lines) {
    const normalizedCounterparty = normalizeNote(line.counterparty);
    const keyParts = [line.direction, line.accountNumber, line.currency, line.amount.trim(), line.date, line.time, normalizedCounterparty];
    if (line.reference) keyParts.push(line.reference.trim());
    const baseKey = keyParts.join("|");
    const count = seen.get(baseKey) ?? 0;
    if (count > 0 && !options.preserveAllLines) continue;
    seen.set(baseKey, count + 1);
    const key = count === 0 ? baseKey : `${baseKey}#${count}`;

    const type = typeOf(line);
    const baseNotes = line.direction === "paid" ? line.counterparty.trim() : `From ${line.counterparty.trim()}`;
    const trimmedRef = line.reference?.trim();
    const notes = trimmedRef ? `${baseNotes} · REF# ${trimmedRef}` : baseNotes;
    const normalizedNote = line.direction === "paid" ? normalizedCounterparty : normalizeNote(baseNotes);
    const amount = readAmount(line.amount, line.currency);
    const { accountId, known, hasEligibleAccount } = chooseAccount(line, index, Boolean(options.requireKnownAccount));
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
    if (!hasEligibleAccount) problem ??= `Add a ${line.currency} account first.`;

    let duplicate = false;
    let duplicateAccountIds: string[] | undefined;

    if (!problem && amount !== null && occurredDate !== null) {
      const signedMinor = type === "expense" ? -amount.minor : amount.minor;
      if (options.requireKnownAccount) {
        const eligibleIds = index.accountsByCurrency.get(line.currency)?.accountIds ?? [];
        duplicateAccountIds = [];
        for (const candidateAccountId of eligibleIds) {
          if (
            matchInLedger(
              candidateAccountId,
              signedMinor,
              occurredDate,
              normalizedNote,
              trimmedRef,
              ctx.timezone,
              index,
              consumedSetFor(candidateAccountId),
            )
          ) {
            duplicateAccountIds.push(candidateAccountId);
          }
        }
        duplicate = accountId !== null && duplicateAccountIds.includes(accountId);
      } else if (accountId !== null) {
        duplicate = matchInLedger(
          accountId,
          signedMinor,
          occurredDate,
          normalizedNote,
          trimmedRef,
          ctx.timezone,
          index,
          consumedSetFor(accountId),
        );
      }
    }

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
      ...(duplicateAccountIds !== undefined ? { duplicateAccountIds } : {}),
      include: !problem && !duplicate,
      problem,
    });
  }

  return drafts;
}

/** Generic category a statement row falls back to when no history or keyword matched. */
export function fallbackCategoryFor(
  type: "expense" | "income",
  categories: readonly Category[],
): Category | null {
  const wanted = type === "expense" ? "other" : "other income";
  return (
    categories.find(
      (category) => category.name.trim().toLowerCase() === wanted && category.appliesTo.includes(type),
    ) ?? null
  );
}

export interface AutoUpdateEntry {
  key: string;
  accountId: string;
  categoryId: string | null;
  line: ExtractedLine;
}

export interface AutoUpdateSelection {
  entries: AutoUpdateEntry[];
  /** Rows skipped because the ledger already has them. */
  alreadyAdded: number;
  /** Rows skipped because they cannot be saved (problem, no account, unreadable amount). */
  skipped: number;
}

/**
 * Pick the rows an automatic statement update may save without review:
 * every non-duplicate, problem-free row, with the generic category filled in
 * where history and keywords found nothing. Identical keys collapse so the
 * same statement uploaded twice in one batch cannot double-post.
 */
export function selectAutoUpdateEntries(
  drafts: readonly ImportDraft[],
  categories: readonly Category[],
): AutoUpdateSelection {
  const entries: AutoUpdateEntry[] = [];
  const seenKeys = new Set<string>();
  let alreadyAdded = 0;
  let skipped = 0;

  for (const draft of drafts) {
    if (seenKeys.has(draft.key)) continue;
    seenKeys.add(draft.key);
    if (draft.problem || !draft.accountId || !draft.amount) {
      skipped += 1;
      continue;
    }
    const duplicateOnAccount =
      draft.duplicate ||
      (draft.duplicateAccountIds?.includes(draft.accountId) ?? false);
    if (duplicateOnAccount) {
      alreadyAdded += 1;
      continue;
    }
    entries.push({
      key: draft.key,
      accountId: draft.accountId,
      categoryId: draft.categoryId ?? fallbackCategoryFor(draft.type, categories)?.id ?? null,
      line: draft.line,
    });
  }

  return { entries, alreadyAdded, skipped };
}

/** App balance at a statement's period end, from today's balance minus everything posted after it. */
export function balanceAtPeriodEndMinor(currentBalanceMinor: number, netAfterPeriodEndMinor: number): number {
  return currentBalanceMinor - netAfterPeriodEndMinor;
}

/**
 * How far the app balance at a statement's end differs from the bank's printed
 * ending balance, after counting the new rows this batch is about to save.
 * An adjustment dated at the period end counts toward that balance, so
 * re-running the same statement computes a zero gap.
 */
export function endingBalanceGapMinor(
  endingBalanceMinor: number,
  currentBalanceMinor: number,
  netAfterPeriodEndMinor: number,
  netNewEntriesMinor: number,
): number {
  return (
    endingBalanceMinor -
    (balanceAtPeriodEndMinor(currentBalanceMinor, netAfterPeriodEndMinor) + netNewEntriesMinor)
  );
}

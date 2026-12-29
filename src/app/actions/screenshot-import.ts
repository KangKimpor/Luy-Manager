"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { isScreenshotImportConfigured, readTransactionScreenshot } from "@/lib/ai/screenshot-reader";
import { requireUserId } from "@/lib/auth";
import { calendarDate, calendarDateTimeToInstant, isCalendarDate, shiftCalendarDate } from "@/lib/calendar";
import { listAccountBankNumbers, listActiveAccountBalances, listMainAccountIds } from "@/lib/data/accounts";
import { dataContext } from "@/lib/data/client";
import { getProfile, listCategories } from "@/lib/data/reference";
import { listEntryHabitLines, listImportCandidates } from "@/lib/data/transactions";
import {
  buildImportDrafts,
  openingBalanceGapMinor,
  resolveRelativeDates,
  SCREENSHOT_MAX_BYTES,
  selectAutoUpdateEntries,
  type AutoUpdateEntry,
  type ExtractedLine,
  type ImportContext,
  type ImportDraft,
} from "@/lib/domain/screenshot-import";
import { PDF_MAX_BYTES } from "@/lib/domain/pdf-text";
import { parseAbaStatementPdf, type ParsedStatement } from "@/lib/domain/statement-parser";
import { buildTransaction } from "@/lib/domain/transactions";
import type { Category } from "@/lib/domain/types";
import { money, sum, type ExchangeRate, type Money } from "@/lib/money";
import { loadUsdKhrRate } from "@/lib/rates/repository";
import { queueTelegramReportRefresh } from "@/lib/telegram/report-refresh";
import { extractedLineSchema, failureMessage, firstIssue, uuidSchema } from "@/lib/validation";

import type { ActionResult } from "./transactions";

/**
 * Adding entries from bank screenshots.
 *
 * Three steps, so that nothing is written until the person has seen every line:
 * read one screenshot (the model call, one image per request to stay under the
 * action body limit), prepare the review list (accounts, categories,
 * duplicates), then save what they ticked in a single insert.
 */

/** ABA prints Cambodian local time, whatever the user's own setting. */
const BANK_TIMEZONE = "Asia/Phnom_Penh";
const MAX_LINES = 200;
const MAX_STATEMENT_LINES = 500;
/** How far back a screenshot's dates are checked against the ledger. */
const MAX_LOOKBACK_DAYS = 120;
/** Bank statements often cover an earlier month or quarter. */
const MAX_STATEMENT_LOOKBACK_DAYS = 400;
const DAY_MS = 86_400_000;

export interface StatementSummary {
  bank: ParsedStatement["bank"];
  accountHolder: string | null;
  accountType: string | null;
  accountNumber: string;
  currency: ParsedStatement["currency"];
  periodFrom: string | null;
  periodTo: string | null;
  openingBalance: Money | null;
  totalMoneyIn: Money | null;
  totalMoneyOut: Money | null;
  endingBalance: Money | null;
  parsedMoneyIn: Money;
  parsedMoneyOut: Money;
  reconciled: boolean;
  reconciliationNote: string | null;
  transactionCount: number;
  /** Matched active account id if this bank account number is already remembered. */
  rememberedAccountId: string | null;
  /** Why this bank number cannot be newly bound on save, if already owned elsewhere. */
  numberConflict: "closed" | "other_currency" | null;
}

function failed(error: unknown): ActionResult<never> {
  return { ok: false, error: failureMessage(error) };
}

function namesFor(categories: readonly Category[], types: readonly Category["appliesTo"][number][]): string[] {
  return categories.filter((category) => category.appliesTo.some((type) => types.includes(type))).map((category) => category.name);
}

const categoryNamesSchema = z.array(z.string().trim().min(1).max(60)).max(80);

function parseCategoryHint(raw: FormDataEntryValue | null): string[] | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = categoryNamesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function resolveReferenceDate(raw: FormDataEntryValue | null, now: Date): string {
  const todayIso = calendarDate(now, BANK_TIMEZONE);
  if (typeof raw !== "string" || !isCalendarDate(raw) || raw > todayIso) return todayIso;
  const rawMs = Date.parse(`${raw}T00:00:00Z`);
  if (!Number.isFinite(rawMs) || now.getTime() - rawMs > MAX_LOOKBACK_DAYS * DAY_MS) return todayIso;
  return raw;
}

async function readImageFromForm(
  form: FormData,
  now: Date,
): Promise<ActionResult<{ lines: ExtractedLine[] }>> {
  if (!isScreenshotImportConfigured()) return { ok: false, error: "Screenshot import is not set up on this server." };

  const file = form.get("image");
  if (!(file instanceof File) || !file.type.startsWith("image/")) return { ok: false, error: "Choose a screenshot image." };
  if (file.size > SCREENSHOT_MAX_BYTES) return { ok: false, error: "That screenshot is too large. Try a smaller one." };

  const hintedExpense = parseCategoryHint(form.get("expenseCategories"));
  const hintedIncome = parseCategoryHint(form.get("incomeCategories"));
  let expenseCategories = hintedExpense;
  let incomeCategories = hintedIncome;
  if (!expenseCategories || !incomeCategories) {
    const categories = await listCategories();
    expenseCategories = namesFor(categories, ["expense"]);
    incomeCategories = namesFor(categories, ["income", "refund"]);
  }

  const rawLines = await readTransactionScreenshot(
    { data: Buffer.from(await file.arrayBuffer()).toString("base64"), mimeType: file.type },
    {
      today: resolveReferenceDate(form.get("capturedDate"), now),
      expenseCategories,
      incomeCategories,
    },
  );
  return { ok: true, data: { lines: resolveRelativeDates(rawLines, BANK_TIMEZONE, now) } };
}

/** Read every transaction on one screenshot. Writes nothing. */
export async function extractScreenshot(form: FormData): Promise<ActionResult<{ lines: ExtractedLine[] }>> {
  try {
    await requireUserId();
    return await readImageFromForm(form, new Date());
  } catch (error) {
    return failed(error);
  }
}

/**
 * Single-screenshot fast path: read the image and preload ledger context in
 * parallel so the review list returns in one round trip instead of two.
 */
export async function extractAndPrepareScreenshot(form: FormData): Promise<ActionResult<{ drafts: ImportDraft[] }>> {
  try {
    await requireUserId();
    const now = new Date();
    const [extracted, accounts, bankNumbers, mainAccountIds, history, categories] = await Promise.all([
      readImageFromForm(form, now),
      listActiveAccountBalances(),
      listAccountBankNumbers(),
      listMainAccountIds(),
      listEntryHabitLines(200),
      listCategories(),
    ]);
    if (!extracted.ok) return extracted;
    if (extracted.data.lines.length === 0) return { ok: true, data: { drafts: [] } };

    const range = ledgerWindow(extracted.data.lines.map((line) => line.date), now);
    const ledger = range ? await listImportCandidates(range.from, range.to) : [];
    const drafts = buildImportDrafts(extracted.data.lines, {
      accounts, bankNumbers, mainAccountIds, history, categories, ledger, timezone: BANK_TIMEZONE, now,
    });
    return { ok: true, data: { drafts } };
  } catch (error) {
    return failed(error);
  }
}

/**
 * The stretch of ledger a batch could repeat: its real dates, a day either side
 * for timezone edges. A misread date (month 13, a year long gone) gets its own
 * problem on its row; it must not throw here or stretch the query over years.
 */
function ledgerWindow(dates: readonly string[], now: Date, lookbackDays = MAX_LOOKBACK_DAYS): { from: Date; to: Date } | null {
  const earliest = now.getTime() - lookbackDays * DAY_MS;
  const times = dates
    .map((date) => ({ date, time: Date.parse(`${date}T00:00:00Z`) }))
    .filter(({ date, time }) => Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date)
    .map(({ time }) => time)
    .filter((time) => time >= earliest && time <= now.getTime() + DAY_MS);
  if (times.length === 0) return null;
  return { from: new Date(Math.min(...times) - 2 * DAY_MS), to: new Date(Math.max(...times) + 2 * DAY_MS) };
}

/**
 * Match a parsed statement against accounts, history, categories, and
 * existing ledger entries. Writes nothing (the caller decides whether the
 * drafts go to review or straight to an automatic update).
 */
async function prepareParsedStatement(
  parsed: ParsedStatement,
): Promise<{
  statement: StatementSummary;
  drafts: ImportDraft[];
  categories: Category[];
  accounts: Awaited<ReturnType<typeof listActiveAccountBalances>>;
}> {
    const now = new Date();
    const range = ledgerWindow(
      parsed.lines.map((line) => line.date),
      now,
      MAX_STATEMENT_LOOKBACK_DAYS,
    );

    const [accounts, bankNumbers, mainAccountIds, history, categories] = await Promise.all([
      listActiveAccountBalances(),
      listAccountBankNumbers(),
      listMainAccountIds(),
      listEntryHabitLines(200),
      listCategories(),
    ]);

    const activeHolder = accounts.find(
      (account) => account.isActive && bankNumbers[account.accountId] === parsed.accountNumber,
    );
    const rememberedAccountId =
      activeHolder && activeHolder.currency === parsed.currency ? activeHolder.accountId : null;
    const numberConflict: StatementSummary["numberConflict"] = rememberedAccountId
      ? null
      : activeHolder
        ? "other_currency"
        : Object.values(bankNumbers).includes(parsed.accountNumber)
          ? "closed"
          : null;

    const candidateAccountIds = accounts
      .filter((account) => account.isActive && account.currency === parsed.currency)
      .map((account) => account.accountId);
    const ledger =
      range && candidateAccountIds.length > 0
        ? await listImportCandidates(range.from, range.to, candidateAccountIds)
        : [];

    const drafts = buildImportDrafts(
      parsed.lines,
      {
        accounts,
        bankNumbers,
        mainAccountIds,
        history,
        categories,
        ledger,
        timezone: BANK_TIMEZONE,
        now,
      },
      { preserveAllLines: true, requireKnownAccount: true },
    );

    const statement: StatementSummary = {
      bank: parsed.bank,
      accountHolder: parsed.accountHolder,
      accountType: parsed.accountType,
      accountNumber: parsed.accountNumber,
      currency: parsed.currency,
      periodFrom: parsed.periodFrom,
      periodTo: parsed.periodTo,
      openingBalance: parsed.openingBalance,
      totalMoneyIn: parsed.totalMoneyIn,
      totalMoneyOut: parsed.totalMoneyOut,
      endingBalance: parsed.endingBalance,
      parsedMoneyIn: parsed.parsedMoneyIn,
      parsedMoneyOut: parsed.parsedMoneyOut,
      reconciled: parsed.reconciled,
      reconciliationNote: parsed.reconciliationNote,
      transactionCount: parsed.lines.length,
      rememberedAccountId,
      numberConflict,
    };

    return { statement, drafts, categories, accounts };
}

/**
 * Parse an ABA Bank PDF account statement and match it against accounts,
 * history, categories, and existing ledger entries. Writes nothing.
 */
export async function extractAndPrepareStatement(
  form: FormData,
): Promise<ActionResult<{ statement: StatementSummary; drafts: ImportDraft[] }>> {
  try {
    await requireUserId();

    const file = form.get("statement");
    if (!(file instanceof File)) {
      return { ok: false, error: "Choose a PDF statement file." };
    }
    const looksLikePdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");
    if (!looksLikePdf) {
      return { ok: false, error: "Choose a PDF statement file." };
    }
    if (file.size === 0) {
      return { ok: false, error: "That PDF file is empty." };
    }
    if (file.size > PDF_MAX_BYTES) {
      return { ok: false, error: "That PDF is too large. Try a statement under 4 MB." };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseAbaStatementPdf(bytes);
    if (parsed.lines.length > MAX_STATEMENT_LINES) {
      return { ok: false, error: `This statement has ${parsed.lines.length} rows, above the ${MAX_STATEMENT_LINES}-entry limit.` };
    }

    const { statement, drafts } = await prepareParsedStatement(parsed);
    return { ok: true, data: { statement, drafts } };
  } catch (error) {
    return failed(error);
  }
}

const MAX_AUTO_UPDATE_FILES = 10;

export interface AutoUpdateStatementResult {
  fileName: string;
  accountNumber: string | null;
  currency: ParsedStatement["currency"] | null;
  transactionCount: number;
  added: number;
  alreadyAdded: number;
}

export interface AutoUpdateResult {
  created: number;
  alreadyAdded: number;
  statements: AutoUpdateStatementResult[];
  /** Opening-balance corrections posted so the app starts each statement where the bank did. */
  adjustments: Array<{ accountNumber: string; currency: ParsedStatement["currency"]; amount: Money; date: string }>;
  /** Statements (or files) nothing was saved from, with the reason why. */
  skipped: Array<{ fileName: string; accountNumber: string | null; reason: string }>;
}

/**
 * Update the ledger from PDF statements with no per-row review.
 *
 * A statement only updates automatically when its balances reconciled and its
 * bank account number is already linked to an active account in the same
 * currency (linked once through the review import). New rows are saved with
 * history or keyword categories where found and the generic category
 * otherwise; rows already in the ledger (matched by bank reference, amount,
 * and time) are skipped, so re-uploading the same statement adds nothing.
 * Anything else is reported in `skipped` for the review flow instead of
 * being guessed at.
 *
 * Adding rows alone cannot fix an account whose balance was already off
 * before the statement period: the printed opening balance is compared with
 * the app balance just before the period, and any difference is posted as a
 * visible adjustment dated before the period. That makes the account match
 * the bank statement ending balance, and because the adjustment sits before
 * the period, re-running the same update computes a zero gap.
 */
export async function updateStatementsAutomatically(
  form: FormData,
): Promise<ActionResult<AutoUpdateResult>> {
  try {
    const userId = await requireUserId();

    const files = [...form.getAll("statements"), ...form.getAll("statement")].filter(
      (entry): entry is File => entry instanceof File,
    );
    if (files.length === 0) {
      return { ok: false, error: "Choose at least one PDF statement." };
    }
    if (files.length > MAX_AUTO_UPDATE_FILES) {
      return { ok: false, error: `Choose at most ${MAX_AUTO_UPDATE_FILES} statements at once.` };
    }

    const statements: AutoUpdateStatementResult[] = [];
    const skipped: AutoUpdateResult["skipped"] = [];
    const entriesByKey = new Map<string, AutoUpdateEntry>();
    let alreadyAdded = 0;
    let allCategories: Category[] = [];
    // One opening check per linked account, anchored on its earliest statement in this batch.
    const pendingOpenings = new Map<string, {
      accountId: string;
      accountNumber: string;
      currency: ParsedStatement["currency"];
      periodFrom: string;
      openingMinor: number;
      currentBalanceMinor: number;
    }>();

    for (const file of files) {
      const looksLikePdf =
        file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!looksLikePdf || file.size === 0) {
        skipped.push({ fileName: file.name, accountNumber: null, reason: "That file is not a readable PDF statement." });
        continue;
      }
      if (file.size > PDF_MAX_BYTES) {
        skipped.push({ fileName: file.name, accountNumber: null, reason: "That PDF is too large. Try a statement under 4 MB." });
        continue;
      }

      let parsed: ParsedStatement;
      try {
        parsed = parseAbaStatementPdf(new Uint8Array(await file.arrayBuffer()));
      } catch (error) {
        skipped.push({
          fileName: file.name,
          accountNumber: null,
          reason: error instanceof Error ? error.message : "Could not read this statement.",
        });
        continue;
      }
      if (parsed.lines.length > MAX_STATEMENT_LINES) {
        skipped.push({
          fileName: file.name,
          accountNumber: parsed.accountNumber,
          reason: `This statement has ${parsed.lines.length} rows, above the ${MAX_STATEMENT_LINES}-entry limit.`,
        });
        continue;
      }

      const { statement, drafts, categories, accounts } = await prepareParsedStatement(parsed);
      allCategories = categories;
      const summary: AutoUpdateStatementResult = {
        fileName: file.name,
        accountNumber: parsed.accountNumber,
        currency: parsed.currency,
        transactionCount: parsed.lines.length,
        added: 0,
        alreadyAdded: 0,
      };
      statements.push(summary);

      if (!parsed.reconciled) {
        skipped.push({
          fileName: file.name,
          accountNumber: parsed.accountNumber,
          reason: `Balances do not match${parsed.reconciliationNote ? `: ${parsed.reconciliationNote}` : "."} Nothing was added automatically.`,
        });
        continue;
      }
      if (!statement.rememberedAccountId) {
        skipped.push({
          fileName: file.name,
          accountNumber: parsed.accountNumber,
          reason: "This bank account is not linked yet. Link it once with Choose PDF statement, then automatic updates will work.",
        });
        continue;
      }

      const periodFrom = statement.periodFrom ?? parsed.lines[0]?.date ?? null;
      const linkedAccount = accounts.find((account) => account.accountId === statement.rememberedAccountId);
      if (periodFrom && parsed.openingBalance && linkedAccount) {
        const previous = pendingOpenings.get(linkedAccount.accountId);
        if (!previous || periodFrom < previous.periodFrom) {
          pendingOpenings.set(linkedAccount.accountId, {
            accountId: linkedAccount.accountId,
            accountNumber: parsed.accountNumber,
            currency: parsed.currency,
            periodFrom,
            openingMinor: parsed.openingBalance.minor,
            currentBalanceMinor: linkedAccount.currentBalance,
          });
        }
      }

      const selection = selectAutoUpdateEntries(drafts, categories);
      summary.added = selection.entries.length;
      summary.alreadyAdded = selection.alreadyAdded;
      alreadyAdded += selection.alreadyAdded;
      for (const entry of selection.entries) {
        if (!entriesByKey.has(entry.key)) entriesByKey.set(entry.key, entry);
      }
    }

    // Compute opening gaps against the ledger as it is now, before this
    // batch saves anything: after saving, the new rows would be counted in
    // both the current balance and the since-period net.
    const adjustmentsToPost: Array<{
      accountId: string;
      accountNumber: string;
      currency: ParsedStatement["currency"];
      gapMinor: number;
      periodFrom: string;
    }> = [];
    for (const pending of pendingOpenings.values()) {
      const periodStart = calendarDateTimeToInstant(`${pending.periodFrom}T00:00`, BANK_TIMEZONE);
      const since = await listImportCandidates(periodStart, new Date(Date.now() + DAY_MS), [pending.accountId]);
      // Candidates were queried for this one account, so they all share its currency.
      const netSince = sum(since.map((candidate) => money(candidate.amount, pending.currency)), pending.currency).minor;
      const gapMinor = openingBalanceGapMinor(pending.openingMinor, pending.currentBalanceMinor, netSince);
      if (gapMinor !== 0) {
        adjustmentsToPost.push({ ...pending, gapMinor });
      }
    }

    const entries = [...entriesByKey.values()];
    let created = 0;
    for (let offset = 0; offset < entries.length; offset += MAX_STATEMENT_LINES) {
      const chunk = entries.slice(offset, offset + MAX_STATEMENT_LINES);
      const saved = await saveImport(chunk, { source: "statement" });
      if (!saved.ok) {
        return {
          ok: false,
          error: created > 0
            ? `Added ${created} entries, then stopped: ${saved.error}`
            : saved.error,
        };
      }
      created += saved.data.created;
    }

    const adjustments: AutoUpdateResult["adjustments"] = [];
    if (adjustmentsToPost.length > 0) {
      const context = await dataContext();
      if (!context) {
        return {
          ok: false,
          error: created > 0
            ? `Added ${created} entries, but the opening balance could not be corrected. Connect Supabase to save entries.`
            : "Connect Supabase to save entries.",
        };
      }
      const profile = await getProfile();
      const baseCurrency = profile?.baseCurrency ?? "USD";
      const adjustmentCategoryId =
        allCategories.find(
          (category) =>
            category.name.trim().toLowerCase() === "balance adjustment" &&
            category.appliesTo.includes("adjustment"),
        )?.id ?? null;

      const rows = await Promise.all(
        adjustmentsToPost.map(async (adjustment) => {
          const periodStart = calendarDateTimeToInstant(`${adjustment.periodFrom}T00:00`, BANK_TIMEZONE);
          // One second before the period opens: the correction belongs to the
          // opening balance, and later checks of this period exclude it.
          const occurredAt = new Date(periodStart.getTime() - 1000);
          const rate = await loadUsdKhrRate({ asOf: occurredAt, timezone: BANK_TIMEZONE }).then(
            (snapshot) => snapshot.rate,
          );
          const row = buildTransaction(
            {
              accountId: adjustment.accountId,
              type: "adjustment",
              amount: money(adjustment.gapMinor, adjustment.currency),
              categoryId: adjustmentCategoryId,
              occurredAt,
              notes: "Opening balance adjustment to match bank statement",
              createdVia: "statement",
            },
            baseCurrency,
            rate,
          );
          adjustments.push({
            accountNumber: adjustment.accountNumber,
            currency: adjustment.currency,
            amount: money(adjustment.gapMinor, adjustment.currency),
            date: shiftCalendarDate(adjustment.periodFrom, -1),
          });
          return { ...row, user_id: userId };
        }),
      );

      const { error } = await context.supabase.from("transactions").insert(rows);
      if (error) {
        return {
          ok: false,
          error: created > 0
            ? `Added ${created} entries, but the opening balance could not be corrected: ${error.message}`
            : error.message,
        };
      }
      for (const path of ["/", "/accounts", "/transactions", "/add", "/budgets", "/reports", "/reports/overall"]) {
        revalidatePath(path);
      }
      queueTelegramReportRefresh(userId);
    }

    return { ok: true, data: { created, alreadyAdded, statements, adjustments, skipped } };
  } catch (error) {
    return failed(error);
  }
}

const linesSchema = z.array(extractedLineSchema).max(MAX_LINES, "That is more lines than one import takes.");

/** Turn read lines into the review list. Writes nothing. */
export async function prepareImport(lines: ExtractedLine[]): Promise<ActionResult<{ drafts: ImportDraft[] }>> {
  try {
    await requireUserId();
    const parsed = linesSchema.safeParse(lines);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    if (parsed.data.length === 0) return { ok: true, data: { drafts: [] } };

    const now = new Date();
    const range = ledgerWindow(parsed.data.map((line) => line.date), now);

    const [accounts, bankNumbers, mainAccountIds, history, categories, ledger] = await Promise.all([
      listActiveAccountBalances(),
      listAccountBankNumbers(),
      listMainAccountIds(),
      listEntryHabitLines(200),
      listCategories(),
      range ? listImportCandidates(range.from, range.to) : Promise.resolve([]),
    ]);

    const drafts = buildImportDrafts(parsed.data, {
      accounts, bankNumbers, mainAccountIds, history, categories, ledger, timezone: BANK_TIMEZONE, now,
    });
    return { ok: true, data: { drafts } };
  } catch (error) {
    return failed(error);
  }
}

const entriesSchema = z
  .array(z.object({
    key: z.string().max(400),
    accountId: uuidSchema,
    categoryId: uuidSchema.nullable(),
    line: extractedLineSchema,
  }))
  .max(MAX_STATEMENT_LINES, "That is more lines than one import takes.");

const importSourceSchema = z.enum(["screenshot", "statement"]);

export interface ImportEntry {
  key: string;
  accountId: string;
  categoryId: string | null;
  line: ExtractedLine;
}

export interface SaveImportOptions {
  source?: "screenshot" | "statement";
}

/**
 * Save the ticked entries.
 *
 * Each row is rebuilt from its line on the server, the same way the review list
 * was, so a client cannot send an amount the source never showed. Currency
 * comes from the account row, and a line in another currency is refused rather
 * than converted: a riel payment does not belong in a dollar account.
 */
export async function saveImport(
  entries: ImportEntry[],
  options?: SaveImportOptions,
): Promise<ActionResult<{ created: number }>> {
  try {
    const userId = await requireUserId();
    const parsed = entriesSchema.safeParse(entries);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    if (parsed.data.length === 0) return { ok: false, error: "Tick at least one entry to add." };
    const source = importSourceSchema.parse(options?.source ?? "screenshot");

    const context = await dataContext();
    if (!context) return { ok: false, error: "Connect Supabase to save entries." };

    const [accounts, categories, profile] = await Promise.all([listActiveAccountBalances(), listCategories(), getProfile()]);
    const baseCurrency = profile?.baseCurrency ?? "USD";
    const now = new Date();
    const rates = new Map<string, Promise<ExchangeRate>>();
    const rateOn = (date: string, asOf: Date) => {
      if (!rates.has(date)) rates.set(date, loadUsdKhrRate({ asOf, timezone: BANK_TIMEZONE }).then((snapshot) => snapshot.rate));
      return rates.get(date)!;
    };

    const validated: Array<{
      accountId: string;
      categoryId: string | null;
      date: string;
      draft: ImportDraft;
      occurredAt: Date;
    }> = [];

    for (const entry of parsed.data) {
      const account = accounts.find((candidate) => candidate.accountId === entry.accountId);
      if (!account) return { ok: false, error: "That account is not available. Reload and try again." };
      if (account.currency !== entry.line.currency) {
        return { ok: false, error: `${account.name} holds ${account.currency}, this line is ${entry.line.currency}.` };
      }

      const single: ImportContext = {
        accounts: [account], bankNumbers: {}, mainAccountIds: [], history: [], categories: [], ledger: [], timezone: BANK_TIMEZONE, now,
      };
      const [draft] = buildImportDrafts([entry.line], single);
      if (draft.problem || !draft.amount) return { ok: false, error: draft.problem ?? "That amount could not be read." };

      if (entry.categoryId) {
        const category = categories.find((candidate) => candidate.id === entry.categoryId);
        if (!category || !category.appliesTo.includes(draft.type)) {
          return { ok: false, error: "That category is not available. Reload and try again." };
        }
      }

      const occurredAt = new Date(draft.occurredAt);
      // Kick off distinct historical rate lookups in parallel instead of awaiting per row.
      rateOn(entry.line.date, occurredAt);
      validated.push({ accountId: account.accountId, categoryId: entry.categoryId, date: entry.line.date, draft, occurredAt });
    }

    const rows = await Promise.all(
      validated.map(async ({ accountId, categoryId, date, draft, occurredAt }) => {
        const row = buildTransaction(
          {
            accountId,
            type: draft.type,
            amount: draft.amount!,
            categoryId,
            occurredAt,
            notes: draft.notes,
            createdVia: source,
          },
          baseCurrency,
          await rateOn(date, occurredAt),
        );
        return { ...row, user_id: userId };
      }),
    );

    const { error } = await context.supabase.from("transactions").insert(rows);
    if (error) return { ok: false, error: error.message };

    await rememberBankNumbers(context.supabase, context.userId, parsed.data);

    for (const path of ["/", "/accounts", "/transactions", "/add", "/budgets", "/reports", "/reports/overall"]) {
      revalidatePath(path);
    }
    queueTelegramReportRefresh(userId);
    return { ok: true, data: { created: rows.length } };
  } catch (error) {
    return failed(error);
  }
}

/**
 * Note each account's bank number the first time an import uses it.
 *
 * Best effort: the entries are already saved, and a number that cannot be
 * remembered (the column missing before migration 0021, or a number already on
 * another account) only means the next import asks again.
 */
async function rememberBankNumbers(
  supabase: NonNullable<Awaited<ReturnType<typeof dataContext>>>["supabase"],
  userId: string,
  entries: readonly ImportEntry[],
): Promise<void> {
  try {
    await rememberEach(supabase, userId, entries);
  } catch (error) {
    console.error("screenshot import: could not remember account numbers", error instanceof Error ? error.message : error);
  }
}

async function rememberEach(
  supabase: NonNullable<Awaited<ReturnType<typeof dataContext>>>["supabase"],
  userId: string,
  entries: readonly ImportEntry[],
): Promise<void> {
  const known = await listAccountBankNumbers();
  const taken = new Set(Object.values(known));

  // Only bind a bank account number when every saved entry for that number
  // agrees on one account, so a single-row override cannot bind the wrong account.
  const accountsByNumber = new Map<string, Set<string>>();
  for (const entry of entries) {
    const digits = entry.line.accountNumber;
    let ids = accountsByNumber.get(digits);
    if (!ids) {
      ids = new Set();
      accountsByNumber.set(digits, ids);
    }
    ids.add(entry.accountId);
  }

  for (const [digits, accountIds] of accountsByNumber) {
    if (accountIds.size !== 1) continue;
    const [accountId] = accountIds;
    if (known[accountId] || taken.has(digits)) continue;
    known[accountId] = digits;
    taken.add(digits);

    const { error } = await supabase
      .from("accounts")
      .update({ bank_number: digits })
      .eq("id", accountId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .is("bank_number", null);
    if (error && error.code !== "42703" && error.code !== "PGRST204") {
      console.error("screenshot import: could not remember account number", error.message);
    }
  }
}


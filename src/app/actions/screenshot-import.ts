"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { isScreenshotImportConfigured, readTransactionScreenshot } from "@/lib/ai/screenshot-reader";
import { requireUserId } from "@/lib/auth";
import { calendarDate, isCalendarDate } from "@/lib/calendar";
import { listAccountBankNumbers, listActiveAccountBalances, listMainAccountIds } from "@/lib/data/accounts";
import { dataContext } from "@/lib/data/client";
import { getProfile, listCategories } from "@/lib/data/reference";
import { listEntryHabitLines, listImportCandidates } from "@/lib/data/transactions";
import {
  buildImportDrafts,
  resolveRelativeDates,
  SCREENSHOT_MAX_BYTES,
  type ExtractedLine,
  type ImportContext,
  type ImportDraft,
} from "@/lib/domain/screenshot-import";
import { buildTransaction } from "@/lib/domain/transactions";
import type { Category } from "@/lib/domain/types";
import type { ExchangeRate } from "@/lib/money";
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
/** How far back a screenshot's dates are checked against the ledger. */
const MAX_LOOKBACK_DAYS = 120;
const DAY_MS = 86_400_000;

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
function ledgerWindow(dates: readonly string[], now: Date): { from: Date; to: Date } | null {
  const earliest = now.getTime() - MAX_LOOKBACK_DAYS * DAY_MS;
  const times = dates
    .map((date) => ({ date, time: Date.parse(`${date}T00:00:00Z`) }))
    .filter(({ date, time }) => Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date)
    .map(({ time }) => time)
    .filter((time) => time >= earliest && time <= now.getTime() + DAY_MS);
  if (times.length === 0) return null;
  return { from: new Date(Math.min(...times) - 2 * DAY_MS), to: new Date(Math.max(...times) + 2 * DAY_MS) };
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
  .max(MAX_LINES, "That is more lines than one import takes.");

export interface ImportEntry {
  key: string;
  accountId: string;
  categoryId: string | null;
  line: ExtractedLine;
}

/**
 * Save the ticked entries.
 *
 * Each row is rebuilt from its line on the server, the same way the review list
 * was, so a client cannot send an amount the screenshot never showed. Currency
 * comes from the account row, and a line in another currency is refused rather
 * than converted: a riel payment does not belong in a dollar account.
 */
export async function saveImport(entries: ImportEntry[]): Promise<ActionResult<{ created: number }>> {
  try {
    const userId = await requireUserId();
    const parsed = entriesSchema.safeParse(entries);
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
    if (parsed.data.length === 0) return { ok: false, error: "Tick at least one entry to add." };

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
            createdVia: "screenshot",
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
  for (const entry of entries) {
    const digits = entry.line.accountNumber;
    if (known[entry.accountId] || taken.has(digits)) continue;
    known[entry.accountId] = digits;
    taken.add(digits);

    const { error } = await supabase
      .from("accounts")
      .update({ bank_number: digits })
      .eq("id", entry.accountId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .is("bank_number", null);
    if (error && error.code !== "42703") console.error("screenshot import: could not remember account number", error.message);
  }
}


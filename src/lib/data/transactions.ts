/**
 * Reading transactions, with the filters and paging the list actually needs.
 *
 * The dashboard's `slice(0, 8)` was fine against demo data. Against a real ledger
 * it would fetch every row a user has ever recorded in order to show eight of
 * them, so filtering and paging happen in the database, on the
 * `(user_id, occurred_at desc, id desc) where deleted_at is null` index.
 */

import { cache } from "react";

import type {
  EntryHabitLine,
  Transaction,
  TransactionType,
  LedgerLine,
} from "@/lib/domain/types";
import { DEMO_TRANSACTIONS } from "@/lib/demo-data";
import type { ImportCandidate } from "@/lib/domain/screenshot-import";

import {
  asRow,
  asRows,
  DataError,
  dataContext,
  ENTRY_HABIT_COLUMNS,
  TRANSACTION_COLUMNS,
  LEDGER_LINE_COLUMNS,
  type DataContext,
} from "./client";
import { mapRows, toEntryHabitLine, toLedgerLine, toTransaction, type Row } from "./mappers";

export interface TransactionFilter {
  /** Inclusive lower bound on `occurred_at`. */
  from?: Date;
  /** Inclusive upper bound on `occurred_at`. */
  to?: Date;
  accountId?: string;
  categoryId?: string;
  type?: TransactionType;
  /** Free text, matched against notes. */
  search?: string;
  /** Include soft-deleted rows, for the restore view. */
  includeDeleted?: boolean;
}

/**
 * The subset of the PostgREST builder this filter needs.
 *
 * Declared explicitly rather than inferred from the client. The real builder type
 * is recursive and generic, and threading it through a helper makes TypeScript
 * give up with "type instantiation is excessively deep". Naming only the five
 * methods used keeps the helper checkable.
 */
interface FilterableQuery {
  gte(column: string, value: string): FilterableQuery;
  lte(column: string, value: string): FilterableQuery;
  eq(column: string, value: string): FilterableQuery;
  is(column: string, value: null): FilterableQuery;
  ilike(column: string, value: string): FilterableQuery;
}

/**
 * Apply a filter to a query.
 *
 * Extracted because the rows and the count have to agree exactly; building the
 * predicate twice is how a total ends up disagreeing with the rows beneath it.
 */
function applyFilter<Q>(query: Q, filter: TransactionFilter): Q {
  let q = query as FilterableQuery;

  if (!filter.includeDeleted) q = q.is("deleted_at", null);
  if (filter.from) q = q.gte("occurred_at", filter.from.toISOString());
  if (filter.to) q = q.lte("occurred_at", filter.to.toISOString());
  if (filter.accountId) q = q.eq("account_id", filter.accountId);
  if (filter.categoryId) q = q.eq("category_id", filter.categoryId);
  if (filter.type) q = q.eq("type", filter.type);
  if (filter.search && filter.search.trim() !== "") {
    // Escape the wildcards a user can type, so a literal % does not match
    // everything and turn a narrow search into a full scan.
    const term = filter.search.trim().replace(/[%_]/g, (c) => `\\${c}`);
    q = q.ilike("notes", `%${term}%`);
  }

  return q as Q;
}

/** Filter demo data the same way, so demo mode behaves like the real thing. */
function filterDemo(filter: TransactionFilter): Transaction[] {
  return DEMO_TRANSACTIONS.filter((t) => {
    const at = new Date(t.occurredAt).getTime();
    if (filter.from && at < filter.from.getTime()) return false;
    if (filter.to && at > filter.to.getTime()) return false;
    if (filter.accountId && t.accountId !== filter.accountId) return false;
    if (filter.categoryId && t.categoryId !== filter.categoryId) return false;
    if (filter.type && t.type !== filter.type) return false;
    if (filter.search && filter.search.trim() !== "") {
      const term = filter.search.trim().toLowerCase();
      if (!(t.notes ?? "").toLowerCase().includes(term)) return false;
    }
    return true;
  }).sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
}

/** Recent rows for previews and entry habits, where no total count is displayed. */
export async function listRecentTransactions(
  filter: TransactionFilter = {},
  limit = 5,
): Promise<Transaction[]> {
  const size = Math.min(200, Math.max(1, Math.trunc(limit)));
  return listRecentTransactionsCached(
    filter.from?.getTime(),
    filter.to?.getTime(),
    filter.accountId,
    filter.categoryId,
    filter.type,
    filter.search?.trim() || undefined,
    Boolean(filter.includeDeleted),
    size,
  );
}

/**
 * Primitive-keyed request cache for recent transaction queries so streaming
 * dashboard cards and shared helpers never run the same preview query twice.
 */
const listRecentTransactionsCached = cache(
  async (
    fromMs: number | undefined,
    toMs: number | undefined,
    accountId: string | undefined,
    categoryId: string | undefined,
    type: TransactionType | undefined,
    search: string | undefined,
    includeDeleted: boolean,
    size: number,
  ): Promise<Transaction[]> => {
    const filter: TransactionFilter = {
      from: fromMs !== undefined ? new Date(fromMs) : undefined,
      to: toMs !== undefined ? new Date(toMs) : undefined,
      accountId,
      categoryId,
      type,
      search,
      includeDeleted,
    };
    const context = await dataContext();
    if (!context) return filterDemo(filter).slice(0, size);

    const { data, error } = await applyFilter(
      context.supabase.from("transactions").select(TRANSACTION_COLUMNS),
      filter,
    )
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(size);

    if (error) throw new DataError("load your recent transactions", error);
    return mapRows(asRows(data), toTransaction, "transactions");
  },
);

/**
 * Slim recent rows for entry habit learning on /add.
 *
 * Fetches only the five columns `learnEntryHabits` inspects instead of all
 * seventeen transaction columns, trimming the prefetched `/add` payload.
 */
export const listEntryHabitLines = cache(async (limit = 200): Promise<EntryHabitLine[]> => {
  const size = Math.min(200, Math.max(1, Math.trunc(limit)));
  const context = await dataContext();
  if (!context) return filterDemo({}).slice(0, size);

  const { data, error } = await context.supabase
    .from("transactions")
    .select(ENTRY_HABIT_COLUMNS)
    .is("deleted_at", null)
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(size);

  if (error) throw new DataError("load your recent transactions", error);
  return mapRows(asRows(data), toEntryHabitLine, "transactions");
});

/**
 * Every transaction in a date range, for the dashboard aggregates.
 *
 * Aggregations need every matching row. Explicit pages avoid PostgREST's response
 * cap silently cutting an annual report short. Count once, then read the remaining
 * pages in parallel, using the first page's actual size if the API cap is lower.
 *
 * Keyed internally by primitive millisecond timestamps so two server components
 * calling with distinct `Date` instances for the same period share one query.
 */
export async function listTransactionsInRange(from: Date, to: Date): Promise<Transaction[]> {
  validateRange(from, to);
  return listTransactionsInRangeCached(from.getTime(), to.getTime());
}

const listTransactionsInRangeCached = cache(
  async (fromMs: number, toMs: number): Promise<Transaction[]> => {
    const from = new Date(fromMs);
    const to = new Date(toMs);
    const context = await dataContext();
    if (!context) return filterDemo({ from, to });
    return readTransactionsInRange(context, from, to);
  },
);

export async function listLedgerLinesInRange(from: Date, to: Date): Promise<LedgerLine[]> {
  validateRange(from, to);
  return listLedgerLinesInRangeCached(from.getTime(), to.getTime());
}

const listLedgerLinesInRangeCached = cache(
  async (fromMs: number, toMs: number): Promise<LedgerLine[]> => {
    const from = new Date(fromMs);
    const to = new Date(toMs);
    const context = await dataContext();
    if (!context) return filterDemo({ from, to });
    return readLedgerLinesInRange(context, from, to);
  },
);

function validateRange(from: Date, to: Date) {
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
    throw new DataError("load transactions for that period", new Error("Choose a valid date range."));
  }
}

/** Shared with the sessionless bot: every page is explicitly owner-scoped. */
export async function readTransactionsInRange(
  context: DataContext,
  from: Date,
  to: Date,
): Promise<Transaction[]> {
  return (await readRangeRows(context, from, to, TRANSACTION_COLUMNS)).map(toTransaction);
}

export async function readLedgerLinesInRange(context: DataContext, from: Date, to: Date): Promise<LedgerLine[]> {
  return (await readRangeRows(context, from, to, LEDGER_LINE_COLUMNS)).map(toLedgerLine);
}

// Must not exceed the project's configured PostgREST max_rows (default 1000).
export const LEDGER_PAGE_SIZE = 1000;

async function readRangeRows(context: DataContext, from: Date, to: Date, columns: string): Promise<Row[]> {
  validateRange(from, to);
  const readPage = async (offset: number, size: number, counted = false) => {
    const result = await context.supabase
      .from("transactions")
      .select(columns, counted ? { count: "exact" } : undefined)
      .eq("user_id", context.userId)
      .is("deleted_at", null)
      .gte("occurred_at", from.toISOString())
      .lte("occurred_at", to.toISOString())
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + size - 1);
    if (result.error) throw new DataError("load transactions for that period", result.error);
    return { rows: asRows(result.data), count: result.count };
  };
  const first = await readPage(0, LEDGER_PAGE_SIZE, true);
  const total = first.count;
  if (total === null || !Number.isSafeInteger(total) || total < 0) {
    throw new DataError("load transactions for that period", new Error("The entry count could not be verified."));
  }
  const changed = () => new DataError("load transactions for that period", new Error("Entries changed while loading. Reload to get complete totals."));
  if ((first.rows.length === 0 && total > 0) || first.rows.length > total) throw changed();
  const size = first.rows.length || LEDGER_PAGE_SIZE;
  const offsets = Array.from({ length: Math.ceil((total - first.rows.length) / size) }, (_, index) => (index + 1) * size);
  const rest = await Promise.all(offsets.map(offset => readPage(offset, size)));
  if (rest.some(page => page.count !== null && page.count !== total)) throw changed();
  const rows = [...first.rows, ...rest.flatMap(page => page.rows)];
  const ids = new Set<string>();
  for (const row of rows) {
    if (typeof row.id !== "string" || ids.has(row.id)) throw changed();
    ids.add(row.id);
  }
  if (rows.length !== total) throw changed();
  return rows;
}

/** One transaction, for the edit form. */
export const getTransaction = cache(async (id: string): Promise<Transaction | null> => {
  const context = await dataContext();
  if (!context) return DEMO_TRANSACTIONS.find((t) => t.id === id) ?? null;

  const { data, error } = await context.supabase
    .from("transactions")
    .select(TRANSACTION_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) throw new DataError("load that transaction", error);
  const row = asRow(data);
  return row ? toTransaction(row) : null;
});

/** Soft-deleted transactions, newest first, for the restore view. */
export async function listDeletedTransactions(limit = 50, filter: TransactionFilter = {}): Promise<Transaction[]> {
  const context = await dataContext();
  if (!context) return [];

  const { data, error } = await applyFilter(context.supabase
    .from("transactions")
    .select(TRANSACTION_COLUMNS).eq("user_id", context.userId), { ...filter, includeDeleted: true })
    .not("deleted_at", "is", null)
    .order("deleted_at", { ascending: false })
    .limit(limit);

  if (error) throw new DataError("load deleted transactions", error);
  return mapRows(asRows(data), toTransaction, "transactions");
}

const IMPORT_CANDIDATES_PAGE_SIZE = 1000;
const IMPORT_CANDIDATES_MAX_PAGES = 5;

/**
 * Live entries in a window, for spotting an imported line already in the ledger.
 *
 * Filtered by owner explicitly as well as by RLS, ordered deterministically,
 * and paginated so a multi-month bank statement does not silently miss
 * duplicates past PostgREST's 1000-row cap.
 */
export async function listImportCandidates(
  from: Date,
  to: Date,
  accountIds?: readonly string[],
): Promise<ImportCandidate[]> {
  const context = await dataContext();
  if (!context) return [];

  const rows: Row[] = [];
  for (let page = 0; page < IMPORT_CANDIDATES_MAX_PAGES; page += 1) {
    const offset = page * IMPORT_CANDIDATES_PAGE_SIZE;
    let query = context.supabase
      .from("transactions")
      .select("id, account_id, amount, occurred_at, notes, created_via")
      .eq("user_id", context.userId)
      .is("deleted_at", null)
      .gte("occurred_at", from.toISOString())
      .lte("occurred_at", to.toISOString());

    if (accountIds && accountIds.length > 0) {
      query = query.in("account_id", [...accountIds]);
    }

    const { data, error } = await query
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + IMPORT_CANDIDATES_PAGE_SIZE - 1);

    if (error) throw new DataError("check for entries you already added", error);
    const batch = asRows(data);
    rows.push(...batch);
    if (batch.length < IMPORT_CANDIDATES_PAGE_SIZE) break;
  }

  return rows.flatMap((row) =>
    typeof row.id === "string" && typeof row.account_id === "string" && typeof row.occurred_at === "string"
      ? [{
          id: row.id,
          accountId: row.account_id,
          amount: Number(row.amount),
          occurredAt: row.occurred_at,
          notes: typeof row.notes === "string" ? row.notes : null,
          createdVia: typeof row.created_via === "string" ? row.created_via : undefined,
        }]
      : [],
  );
}

/**
 * Reading accounts and their derived balances.
 *
 * Balances come from the `account_balances` view rather than being computed here,
 * so the figure on screen is the one the database derives from the ledger and
 * cannot drift from it.
 */

import { cache } from "react";

import type { Account, AccountBalance } from "@/lib/domain/types";
import { DEMO_ACCOUNTS, DEMO_MAIN_ACCOUNT_IDS } from "@/lib/demo-data";

import {
  ACCOUNT_BALANCE_COLUMNS,
  ACCOUNT_COLUMNS,
  ACCOUNT_COLUMNS_WITH_BANK_NUMBER,
  asRow,
  asRows,
  DataError,
  dataContext,
} from "./client";
import { mapRows, toAccount, toAccountBalance } from "./mappers";

/**
 * Every account with its current balance, closed ones included.
 *
 * Closed accounts are returned rather than filtered because they still hold money
 * the user needs to see; `countsTowardNetWorth` is what keeps them out of totals.
 * Ordered by the user's own `sort_order` first so the list matches whatever
 * arrangement they chose, with name as a stable tie-break.
 */
export const listAccountBalances = cache(async (): Promise<AccountBalance[]> => {
  const context = await dataContext();
  if (!context) return DEMO_ACCOUNTS;

  const { data, error } = await context.supabase
    .from("account_balances")
    .select(ACCOUNT_BALANCE_COLUMNS)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) throw new DataError("load your accounts", error);

  return mapRows(asRows(data), toAccountBalance, "account_balances");
});

/** Only the accounts a new entry should offer: the ones still in use. */
export const listActiveAccountBalances = cache(async (): Promise<AccountBalance[]> => {
  return (await listAccountBalances()).filter((account) => account.isActive);
});

/** Postgres 42703 or PostgREST PGRST204: optional column migration has not reached this database yet. */
function isMissingColumnError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

/**
 * The accounts this person marked as main, which lead the entry screens.
 *
 * A preference, not a figure: if the column is missing because migration 0020
 * has not been applied yet, entry falls back to learned use instead of failing
 * the whole Add screen. Any other error is a real failure and is raised.
 */
export const listMainAccountIds = cache(async (): Promise<string[]> => {
  const context = await dataContext();
  if (!context) return [...DEMO_MAIN_ACCOUNT_IDS];

  const { data, error } = await context.supabase
    .from("accounts")
    .select("id")
    .eq("user_id", context.userId)
    .eq("is_main", true)
    .is("deleted_at", null);

  if (error) {
    if (isMissingColumnError(error)) return [];
    throw new DataError("load your main accounts", error);
  }

  return asRows(data).flatMap((row) => (typeof row.id === "string" ? [row.id] : []));
});

/** A single account for editing, or null when it does not exist for this user. */
export const getAccount = cache(async (id: string): Promise<Account | null> => {
  const context = await dataContext();
  if (!context) return null;

  let { data, error } = await context.supabase
    .from("accounts")
    .select(ACCOUNT_COLUMNS_WITH_BANK_NUMBER)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();

  if (isMissingColumnError(error)) {
    ({ data, error } = await context.supabase
      .from("accounts")
      .select(ACCOUNT_COLUMNS)
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle());
  }

  if (error) throw new DataError("load that account", error);
  const row = asRow(data);
  if (!row) return null;

  return toAccount(row);
});

/** A lookup keyed by account id, for rendering transaction rows. */
export const accountLookup = cache(async (): Promise<Record<string, AccountBalance>> => {
  const accounts = await listAccountBalances();
  return Object.fromEntries(accounts.map((account) => [account.accountId, account]));
});

/**
 * The bank account number remembered for each account, for screenshot import.
 *
 * Keyed by account id. A database that has not applied migration 0021 has no
 * column to read, and import then simply asks which account each number is.
 */
export const listAccountBankNumbers = cache(async (): Promise<Record<string, string>> => {
  const context = await dataContext();
  if (!context) return {};

  const { data, error } = await context.supabase
    .from("accounts")
    .select("id, bank_number")
    .eq("user_id", context.userId)
    .is("deleted_at", null)
    .not("bank_number", "is", null);

  if (error) {
    if (isMissingColumnError(error)) return {};
    throw new DataError("load your bank account numbers", error);
  }

  const numbers: Record<string, string> = {};
  for (const row of asRows(data)) {
    if (typeof row.id === "string" && typeof row.bank_number === "string") numbers[row.id] = row.bank_number;
  }
  return numbers;
});

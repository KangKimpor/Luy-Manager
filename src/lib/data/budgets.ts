/**
 * Reading budgets.
 *
 * A budget row is only half the picture; the other half is actual spending, which
 * `spendingByCategory` in the domain layer already produces. They are combined in
 * `@/lib/domain/budgets`, keeping this module to fetching alone.
 */

import { cache } from "react";

import type { Budget, LedgerLine } from "@/lib/domain/types";
import { DEMO_BUDGETS } from "@/lib/demo-data";
import { type BudgetProgress, currentPeriod, summarizeBudgets } from "@/lib/domain/budgets";
import type { ExchangeRate } from "@/lib/money";
import type { Period } from "@/lib/period";
import { listLedgerLinesInRange } from "./transactions";

import { asRows, BUDGET_COLUMNS, DataError, dataContext } from "./client";
import { mapRows, toBudget } from "./mappers";

export const listBudgets = cache(async (): Promise<Budget[]> => {
  const context = await dataContext();
  if (!context) return DEMO_BUDGETS;

  const { data, error } = await context.supabase
    .from("budgets")
    .select(BUDGET_COLUMNS)
    .is("deleted_at", null)
    .eq("is_active", true)
    .order("period", { ascending: true })
    .order("starts_on", { ascending: false });

  if (error) throw new DataError("load your budgets", error);
  return mapRows(asRows(data), toBudget, "budgets");
});

/** Read only the periods the active budgets actually cover, including annual anchors. */
export async function listBudgetProgress(rate: ExchangeRate, now = new Date(), timezone?: string) {
  const budgets = await listBudgets();
  if (budgets.length === 0) return [];

  const periods = budgets.map((budget) => currentPeriod(budget, now));
  const from = new Date(Math.min(...periods.map((period) => period.from.getTime())));
  // The transaction reader is inclusive; budget periods have an exclusive end.
  const to = new Date(Math.max(...periods.map((period) => period.to.getTime())) - 1);
  const transactions = await listLedgerLinesInRange(from, to);
  return summarizeBudgets(budgets, transactions, rate, now, timezone);
}

/**
 * Load active budget progress and current-month ledger lines in one union read.
 *
 * Avoids the two-wave waterfall and duplicate full-month transaction scan when
 * the Budgets screen needs both budget progress (anchored to each budget's own
 * start date) and unbudgeted spending for the current calendar month.
 */
export async function loadBudgetsWithMonthLines(
  period: Period,
  rate: ExchangeRate | Promise<ExchangeRate>,
  now = new Date(),
  timezone?: string | Promise<string | undefined>,
): Promise<{ progress: BudgetProgress[]; monthLines: LedgerLine[] }> {
  const [{ budgets, lines }, resolvedRate, resolvedTimezone] = await Promise.all([
    listBudgets().then(async (activeBudgets) => {
      const windows = activeBudgets.map((budget) => currentPeriod(budget, now));
      const from = new Date(
        Math.min(period.from.getTime(), ...windows.map((window) => window.from.getTime())),
      );
      const to = new Date(
        Math.max(period.to.getTime(), ...windows.map((window) => window.to.getTime() - 1)),
      );
      const allLines = await listLedgerLinesInRange(from, to);
      return { budgets: activeBudgets, lines: allLines };
    }),
    rate,
    timezone,
  ]);

  const fromMs = period.from.getTime();
  const toMs = period.to.getTime();
  const monthLines = lines.filter((line) => {
    const at = new Date(line.occurredAt).getTime();
    return at >= fromMs && at <= toMs;
  });

  return {
    progress:
      budgets.length === 0
        ? []
        : summarizeBudgets(budgets, lines, resolvedRate, now, resolvedTimezone),
    monthLines,
  };
}

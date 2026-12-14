import { Suspense } from "react";

import { AppLink as Link } from "@/components/app-link";
import { CurrencyToggle } from "@/components/currency-toggle";
import { CategoryBreakdown } from "@/components/dashboard/category-breakdown";
import { CurrencyBadge, MoneyAmount } from "@/components/money-amount";
import { DeferredNetWorthTrend } from "@/components/reports/deferred-net-worth-trend";
import { listAccountBalances } from "@/lib/data/accounts";
import { categoryLookup } from "@/lib/data/reference";
import { listLedgerLinesInRange } from "@/lib/data/transactions";
import { readDisplayCurrency } from "@/lib/display-currency";
import { summarizeNetWorth } from "@/lib/domain/accounts";
import { spendingByCategory, summarizeCashFlow } from "@/lib/domain/transactions";
import type { AccountBalance, Category, LedgerLine } from "@/lib/domain/types";
import { CURRENCIES, type CurrencyCode, isZero, sum } from "@/lib/money";
import { monthPeriod, shiftMonth, trailingMonths, type Period } from "@/lib/period";
import { loadUsdKhrRate, type RateSnapshot } from "@/lib/rates/repository";

function OverallReportBodySkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <div className="stat-group">
        {[0, 1, 2].map((cell) => (
          <div key={cell} className="stat-cell">
            <div className="skeleton h-3.5 w-14 rounded" />
            <div className="skeleton mt-1.5 h-5 w-20 rounded" />
          </div>
        ))}
      </div>

      <section className="sec-wrap">
        <div className="sec-head">
          <div className="skeleton h-5 w-24 rounded" />
          <div className="skeleton h-3.5 w-28 rounded" />
        </div>
        <div className="proto-card space-y-3">
          <div className="space-y-1.5">
            <div className="skeleton h-3.5 w-24 rounded" />
            <div className="skeleton h-7 w-36 rounded" />
          </div>
          <div className="skeleton h-52 w-full rounded-xl" />
        </div>
      </section>

      <section className="sec-wrap">
        <div className="sec-head">
          <div className="skeleton h-5 w-32 rounded" />
          <div className="skeleton h-3.5 w-14 rounded" />
        </div>
        <div className="group-card divide-hairline divide-y">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="flex items-center justify-between gap-3 px-4 py-3.5">
              <div className="skeleton h-4 w-28 rounded" />
              <div className="skeleton h-4 w-20 rounded" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

async function OverallReportBody({
  window,
  displayCurrency,
  ratePromise,
  accountsPromise,
  transactionsPromise,
  categoriesPromise,
}: {
  window: Period;
  displayCurrency: CurrencyCode;
  ratePromise: Promise<RateSnapshot>;
  accountsPromise: Promise<AccountBalance[]>;
  transactionsPromise: Promise<LedgerLine[]>;
  categoriesPromise: Promise<Record<string, Category>>;
}) {
  const [{ rate }, accounts, transactions, categories] = await Promise.all([
    ratePromise,
    accountsPromise,
    transactionsPromise,
    categoriesPromise,
  ]);

  const cashFlow = summarizeCashFlow(transactions, displayCurrency, rate);
  const categoryTotals = spendingByCategory(transactions, displayCurrency, rate);
  const netWorthNow = summarizeNetWorth(accounts, displayCurrency, rate).netWorth;

  const months = Array.from({ length: 12 }, (_, index) =>
    shiftMonth(monthPeriod(window.to), index - 11),
  );
  const monthBounds = months.map((month) => ({
    fromMs: month.from.getTime(),
    toMs: month.to.getTime(),
  }));

  // Group into monthly buckets and currency slices in one pass instead of 14
  // separate full scans and repeated `new Date()` allocations.
  const monthBuckets: LedgerLine[][] = months.map(() => []);
  const currencyBuckets: Record<CurrencyCode, LedgerLine[]> = { USD: [], KHR: [] };

  for (const transaction of transactions) {
    currencyBuckets[transaction.currency].push(transaction);
    const at = new Date(transaction.occurredAt).getTime();
    for (let index = 0; index < monthBounds.length; index += 1) {
      const bound = monthBounds[index];
      if (at >= bound.fromMs && at <= bound.toMs) {
        monthBuckets[index].push(transaction);
        break;
      }
    }
  }

  const monthly = months.map((month, index) => ({
    month,
    flow: summarizeCashFlow(monthBuckets[index], displayCurrency, rate),
  }));

  const trend: Array<{ label: string; minor: number }> = [];
  let running = netWorthNow.minor;
  for (let index = monthly.length - 1; index >= 0; index -= 1) {
    trend.unshift({ label: monthly[index].month.label, minor: running });
    running -= monthly[index].flow.net.minor;
  }

  const spendByCurrency = CURRENCIES.map((code) => ({
    code,
    spent: summarizeCashFlow(currencyBuckets[code], displayCurrency, rate).expense,
  }));

  const spendTotal = sum(
    spendByCurrency.map((entry) => entry.spent),
    displayCurrency,
  );

  const currencyShares = spendByCurrency.map((entry) => ({
    ...entry,
    share: isZero(spendTotal) ? 0 : entry.spent.minor / spendTotal.minor,
  }));

  const busiest = monthly.reduce(
    (worst, entry) => (entry.flow.expense.minor > worst.flow.expense.minor ? entry : worst),
    monthly[0],
  );

  return (
    <>
      <div className="stat-group" aria-label="Twelve-month totals">
        <div className="stat-cell">
          <span className="stat-label">Came in</span>
          <MoneyAmount amount={cashFlow.income} className="stat-val text-inflow" />
        </div>
        <div className="stat-cell">
          <span className="stat-label">Spent</span>
          <MoneyAmount amount={cashFlow.expense} className="stat-val text-ink" />
        </div>
        <div className="stat-cell">
          <span className="stat-label">Net</span>
          <MoneyAmount
            amount={cashFlow.net}
            colorBySign={cashFlow.net.minor > 0}
            showPlus={cashFlow.net.minor > 0}
            className="stat-val"
          />
        </div>
      </div>

      <section className="sec-wrap" aria-label="Net worth over time">
        <div className="sec-head">
          <h2 className="sec-title">Net worth</h2>
          <span className="caption">12 months, in {displayCurrency}</span>
        </div>
        <div className="proto-card space-y-3">
          <div>
            <p className="caption">Current total</p>
            <MoneyAmount amount={netWorthNow} className="numeric-lg text-ink mt-0.5 block" />
          </div>
          <DeferredNetWorthTrend points={trend} currency={displayCurrency} />
        </div>
      </section>

      <section className="sec-wrap" aria-label="Month by month breakdown">
        <div className="sec-head">
          <h2 className="sec-title">Month by month</h2>
          <span className="caption">In {displayCurrency}</span>
        </div>
        <div className="group-card">
          <div
            aria-hidden="true"
            className="caption border-hairline hidden grid-cols-4 gap-3 border-b px-4 py-2.5 sm:grid"
          >
            <span>Month</span>
            <span className="text-right">Came in</span>
            <span className="text-right">Spent</span>
            <span className="text-right">Net change</span>
          </div>
          <ul className="stagger-children divide-hairline divide-y">
            {[...monthly].reverse().map((entry) => (
              <li
                key={entry.month.label}
                className="grid grid-cols-2 items-center gap-x-3 gap-y-2 px-4 py-3.5 sm:grid-cols-4 sm:py-3"
              >
                <span className="order-1 text-sm font-medium text-ink">{entry.month.label}</span>
                <div className="order-3 text-xs sm:order-2 sm:text-right">
                  <span className="text-ink-muted mr-1.5 sm:hidden">Came in</span>
                  <MoneyAmount amount={entry.flow.income} className="text-inflow font-medium" />
                </div>
                <div className="order-4 text-right text-xs sm:order-3">
                  <span className="text-ink-muted mr-1.5 sm:hidden">Spent</span>
                  <MoneyAmount amount={entry.flow.expense} className="text-ink font-medium" />
                </div>
                <div className="order-2 text-right text-sm sm:order-4 sm:text-xs">
                  <MoneyAmount
                    amount={entry.flow.net}
                    colorBySign={entry.flow.net.minor > 0}
                    showPlus={entry.flow.net.minor > 0}
                    className="font-semibold text-ink"
                  />
                </div>
              </li>
            ))}
          </ul>
          {busiest && busiest.flow.expense.minor > 0 ? (
            <p className="caption bg-surface-container-low px-4 py-3">
              Heaviest spending was {busiest.month.label} at{" "}
              <MoneyAmount amount={busiest.flow.expense} className="font-semibold text-ink" />.
            </p>
          ) : null}
        </div>
      </section>

      <div className="stagger-children grid items-start gap-5 lg:grid-cols-2">
        <CategoryBreakdown totals={categoryTotals} categories={categories} />

        <section className="sec-wrap lg:mt-0" aria-label="Spending by currency">
          <div className="sec-head">
            <h2 className="sec-title">Spending by currency</h2>
            <span className="caption">Actual paid</span>
          </div>
          <div className="proto-card space-y-3">
            {isZero(spendTotal) ? (
              <p className="text-ink-faint text-body-md">Nothing spent in this window yet.</p>
            ) : (
              <>
                <div
                  className="bg-track flex h-2.5 overflow-hidden rounded-full"
                  role="img"
                  aria-label={`Share of spending by currency, in ${displayCurrency}`}
                >
                  {currencyShares.map((entry) => (
                    <div
                      key={entry.code}
                      className={
                        entry.code === "USD" ? "progress-fill bg-usd" : "progress-fill bg-khr"
                      }
                      style={{ width: `${entry.share * 100}%` }}
                    />
                  ))}
                </div>

                <ul className="divide-hairline divide-y">
                  {currencyShares.map((entry) => (
                    <li
                      key={entry.code}
                      className="flex items-center justify-between gap-3 py-3.5"
                    >
                      <CurrencyBadge currency={entry.code} />
                      <span className="flex items-center gap-3">
                        <MoneyAmount amount={entry.spent} className="numeric-md text-ink" />
                        <span className="caption w-9 text-right">
                          {Math.round(entry.share * 100)}%
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

/**
 * Overall reports, 12-month cash flow, category split and reconstructed net worth.
 */
export default async function ReportsOverallPage() {
  const window = trailingMonths(12);

  const displayCurrencyPromise = readDisplayCurrency();
  const ratePromise = loadUsdKhrRate();
  const accountsPromise = listAccountBalances();
  const transactionsPromise = listLedgerLinesInRange(window.from, window.to);
  const categoriesPromise = categoryLookup();

  const displayCurrency = await displayCurrencyPromise;

  return (
    <div className="page-enter mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link href="/reports" className="text-link font-medium">
          Monthly view
        </Link>
        <CurrencyToggle current={displayCurrency} className="shrink-0" />
      </div>

      <Suspense fallback={<OverallReportBodySkeleton />}>
        <OverallReportBody
          window={window}
          displayCurrency={displayCurrency}
          ratePromise={ratePromise}
          accountsPromise={accountsPromise}
          transactionsPromise={transactionsPromise}
          categoriesPromise={categoriesPromise}
        />
      </Suspense>
    </div>
  );
}

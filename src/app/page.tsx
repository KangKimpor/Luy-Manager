import { Suspense } from "react";

import { AddAgainStrip } from "@/components/dashboard/add-again-strip";
import { BudgetSummaryCard } from "@/components/dashboard/budget-summary-card";
import { CategoryBreakdown } from "@/components/dashboard/category-breakdown";
import { MonthSpendingCard } from "@/components/dashboard/month-spending-card";
import { RecentActivityDays } from "@/components/dashboard/recent-activity-days";
import { TwoPocketsHero } from "@/components/dashboard/two-pockets-hero";
import { isDemoMode } from "@/lib/auth";
import { listAccountBalances } from "@/lib/data/accounts";
import { loadDashboardLedger } from "@/lib/data/dashboard";
import { categoryLookup } from "@/lib/data/reference";
import { listEntryShortcuts } from "@/lib/data/shortcuts";
import { listEntryHabitLines, listRecentTransactions } from "@/lib/data/transactions";
import { otherCurrency, readDisplayCurrency } from "@/lib/display-currency";
import { summarizeCurrencyPockets, summarizeNetWorth } from "@/lib/domain/accounts";
import { learnEntryHabits, mergeEntryHabits, type EntryHabit } from "@/lib/domain/entry-habits";
import {
  dailySpendingBreakdown,
  spendingByCategory,
  summarizeCashFlow,
} from "@/lib/domain/transactions";
import type { AccountBalance, Category, EntryHabitLine, Transaction } from "@/lib/domain/types";
import type { CurrencyCode, ExchangeRate } from "@/lib/money";
import { monthFromParam, monthParam, shiftMonth, type Period } from "@/lib/period";
import { loadUsdKhrRate } from "@/lib/rates/repository";

function AddAgainSkeleton() {
  return (
    <section className="sec-wrap order-2 lg:order-none" aria-hidden="true">
      <div className="sec-head">
        <div className="skeleton h-5 w-24 rounded" />
      </div>
      <div className="flex gap-2.5 overflow-hidden">
        {[128, 142, 136].map((width, index) => (
          <div
            key={index}
            className="skeleton h-[54px] shrink-0 rounded-2xl"
            style={{ width }}
          />
        ))}
      </div>
    </section>
  );
}

function RecentActivitySkeleton() {
  return (
    <section className="sec-wrap order-4 lg:order-none" aria-hidden="true">
      <div className="sec-head">
        <div className="skeleton h-5 w-20 rounded" />
        <div className="skeleton h-4 w-20 rounded" />
      </div>
      <div className="tx-list-group space-y-4 p-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex items-center gap-3">
            <div className="skeleton rounded-tile size-9 shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-4 w-1/2 rounded" />
              <div className="skeleton h-3 w-1/3 rounded" />
            </div>
            <div className="skeleton h-4 w-16 rounded" />
          </div>
        ))}
      </div>
    </section>
  );
}

function DashboardAnalyticsSkeleton() {
  return (
    <>
      <section className="sec-wrap order-3 lg:order-none" aria-hidden="true">
        <div className="month-sec-head">
          <div className="skeleton h-5 w-36 rounded" />
          <div className="skeleton h-3.5 w-20 rounded" />
        </div>
        <div className="proto-card space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((index) => (
              <div key={index} className="space-y-1.5">
                <div className="skeleton h-3.5 w-14 rounded" />
                <div className="skeleton h-5 w-20 rounded" />
              </div>
            ))}
          </div>
          <div className="skeleton h-3 w-48 rounded" />
          <div className="skeleton h-[76px] w-full rounded-xl" />
        </div>
      </section>

      <section className="sec-wrap order-5 lg:order-none" aria-hidden="true">
        <div className="sec-head">
          <div className="skeleton h-5 w-24 rounded" />
          <div className="skeleton h-4 w-16 rounded" />
        </div>
        <div className="proto-card space-y-4">
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2">
              <div className="flex justify-between">
                <div className="skeleton h-4 w-28 rounded" />
                <div className="skeleton h-4 w-20 rounded" />
              </div>
              <div className="skeleton rounded-pill h-1.5 w-full" />
            </div>
          ))}
        </div>
      </section>

      <section className="sec-wrap order-6 lg:order-none" aria-hidden="true">
        <div className="sec-head">
          <div className="skeleton h-5 w-28 rounded" />
          <div className="skeleton h-4 w-24 rounded" />
        </div>
        <div className="proto-card space-y-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="space-y-2">
              <div className="flex justify-between">
                <div className="skeleton h-4 w-32 rounded" />
                <div className="skeleton h-4 w-16 rounded" />
              </div>
              <div className="skeleton rounded-pill h-1.5 w-full" />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

async function DashboardAddAgain({
  shortcutsPromise,
  habitHistoryPromise,
  categoriesPromise,
}: {
  shortcutsPromise: Promise<EntryHabit[]>;
  habitHistoryPromise: Promise<EntryHabitLine[]>;
  categoriesPromise: Promise<Record<string, Category>>;
}) {
  const [shortcuts, habitHistory, categories] = await Promise.all([
    shortcutsPromise,
    habitHistoryPromise,
    categoriesPromise,
  ]);
  const habits = mergeEntryHabits(
    shortcuts,
    learnEntryHabits(habitHistory, Object.values(categories)),
  );
  return <AddAgainStrip habits={habits} categories={categories} limit={5} />;
}

async function DashboardRecentActivity({
  recentPromise,
  categoriesPromise,
  accounts,
  displayCurrency,
  rate,
}: {
  recentPromise: Promise<Transaction[]>;
  categoriesPromise: Promise<Record<string, Category>>;
  accounts: Record<string, AccountBalance>;
  displayCurrency: CurrencyCode;
  rate: ExchangeRate;
}) {
  const [recent, categories] = await Promise.all([recentPromise, categoriesPromise]);
  return (
    <RecentActivityDays
      transactions={recent}
      categories={categories}
      accounts={accounts}
      displayCurrency={displayCurrency}
      rate={rate}
      limit={6}
    />
  );
}

async function DashboardMonthlyAnalytics({
  period,
  previous,
  next,
  displayCurrency,
  rate,
  ledgerPromise,
  categoriesPromise,
}: {
  period: Period;
  previous: Period;
  next: Period;
  displayCurrency: CurrencyCode;
  rate: ExchangeRate;
  ledgerPromise: ReturnType<typeof loadDashboardLedger>;
  categoriesPromise: Promise<Record<string, Category>>;
}) {
  const [ledger, categories] = await Promise.all([ledgerPromise, categoriesPromise]);
  const { lines: transactions, progress } = ledger;

  const cashFlow = summarizeCashFlow(transactions, displayCurrency, rate);
  const dailyBreakdown = dailySpendingBreakdown(transactions, period, displayCurrency, rate);
  const categoryTotals = spendingByCategory(transactions, displayCurrency, rate);

  return (
    <>
      <MonthSpendingCard
        period={period}
        prevHref={`/?month=${monthParam(previous)}`}
        nextHref={`/?month=${monthParam(next)}`}
        cashFlow={cashFlow}
        breakdown={dailyBreakdown}
      />
      {progress.length > 0 ? (
        <BudgetSummaryCard progress={progress} categories={categories} limit={3} />
      ) : null}
      <CategoryBreakdown totals={categoryTotals} categories={categories} limit={4} home />
    </>
  );
}

/**
 * Home dashboard.
 *
 * Every figure is derived server-side from pure domain functions.
 * All queries kick off in parallel up front; the net worth hero flushes as soon
 * as accounts and the exchange rate resolve, while heavier ledger aggregates,
 * recent activity, and quick-add habits stream into matched Suspense boundaries.
 * Phone renders Hero -> Add again -> This month -> Recent -> Budgets -> Where it went;
 * Desktop uses the two-column grid (Hero, Add again, Recent left; This month, Budgets, Where it went right).
 */
export default async function DashboardPage(props: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month } = await props.searchParams;
  const period = monthFromParam(month);

  // Start every read immediately so streaming sections never introduce waterfalls.
  const displayCurrencyPromise = readDisplayCurrency();
  const ratePromise = loadUsdKhrRate();
  const accountsPromise = listAccountBalances();
  const categoriesPromise = categoryLookup();
  const habitHistoryPromise = listEntryHabitLines(200);
  const shortcutsPromise = listEntryShortcuts();
  // Deduplicated with loadDashboardLedger's recent read via primitive-keyed cache().
  const recentPromise = listRecentTransactions({ from: period.from, to: period.to });
  const ledgerPromise = loadDashboardLedger(period, ratePromise.then((s) => s.rate));

  const [displayCurrency, snapshot, accounts] = await Promise.all([
    displayCurrencyPromise,
    ratePromise,
    accountsPromise,
  ]);

  const { rate } = snapshot;
  const lookup = Object.fromEntries(accounts.map((account) => [account.accountId, account]));

  const netWorth = summarizeNetWorth(accounts, displayCurrency, rate);
  const netWorthEquivalent = summarizeNetWorth(
    accounts,
    otherCurrency(displayCurrency),
    rate,
  ).netWorth;
  const pockets = summarizeCurrencyPockets(accounts, displayCurrency, rate);

  const previous = shiftMonth(period, -1);
  const next = shiftMonth(period, 1);

  return (
    <div className="page-enter space-y-5">
      {isDemoMode() ? (
        <p className="flex items-center gap-2 rounded-2xl bg-brand-soft px-4 py-3 text-xs font-medium text-brand">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand" />
          Sample data. Connect your account to make it yours.
        </p>
      ) : null}

      <div className="home-grid">
        <div className="home-col">
          <TwoPocketsHero
            netWorth={netWorth}
            netWorthEquivalent={netWorthEquivalent}
            pockets={pockets}
            snapshot={snapshot}
            displayCurrency={displayCurrency}
          />
          <Suspense fallback={<AddAgainSkeleton />}>
            <DashboardAddAgain
              shortcutsPromise={shortcutsPromise}
              habitHistoryPromise={habitHistoryPromise}
              categoriesPromise={categoriesPromise}
            />
          </Suspense>
          <Suspense fallback={<RecentActivitySkeleton />}>
            <DashboardRecentActivity
              recentPromise={recentPromise}
              categoriesPromise={categoriesPromise}
              accounts={lookup}
              displayCurrency={displayCurrency}
              rate={rate}
            />
          </Suspense>
        </div>

        <div className="home-col">
          <Suspense fallback={<DashboardAnalyticsSkeleton />}>
            <DashboardMonthlyAnalytics
              period={period}
              previous={previous}
              next={next}
              displayCurrency={displayCurrency}
              rate={rate}
              ledgerPromise={ledgerPromise}
              categoriesPromise={categoriesPromise}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

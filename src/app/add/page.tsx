import { AddEntry } from "@/components/add-entry";
import { Card, CardBody } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { isScreenshotImportConfigured } from "@/lib/ai/screenshot-reader";
import { isDemoMode } from "@/lib/auth";
import { listActiveAccountBalances, listMainAccountIds } from "@/lib/data/accounts";
import { calendarDate, validTimezone } from "@/lib/calendar";
import { getProfile, listCategories } from "@/lib/data/reference";
import { listEntryShortcuts } from "@/lib/data/shortcuts";
import { listEntryHabitLines } from "@/lib/data/transactions";
import { countCategoryUsage, entryHabitKey, learnEntryHabits, mergeEntryHabits, resolveEntryHabit } from "@/lib/domain/entry-habits";
import { learnAccountHabits } from "@/lib/domain/account-habits";
import { loadUsdKhrRate } from "@/lib/rates/repository";
import { AppLink as Link } from "@/components/app-link";

/**
 * Entry point for adding an expense, income, or a transfer between accounts.
 *
 * The rate is loaded here rather than in the form because it is a server concern:
 * the daily sync writes it, and both a transfer and a mixed-currency payment need
 * the figure in force now to say what something comes to.
 *
 * Only active accounts are offered. A closed account should not accept new entries,
 * and the server action refuses one anyway, so offering it would be a dead end.
 */
export default async function AddTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; habit?: string }>;
}) {
  const { type, habit } = await searchParams;
  const [accounts, categories, { rate }, profile, history, shortcuts, mainAccountIds] = await Promise.all([
    listActiveAccountBalances(),
    listCategories(),
    loadUsdKhrRate(),
    getProfile(),
    // shortcut: learn from the latest 200 entries using slim habit columns.
    listEntryHabitLines(200),
    listEntryShortcuts(),
    listMainAccountIds(),
  ]);

  if (accounts.length === 0) {
    return (
      <div className="space-y-4">
        <Card>
          <CardBody className="space-y-3 text-center">
            <p className="text-ink text-sm font-semibold">No accounts yet</p>
            <p className="text-ink-muted text-sm">
              A transaction has to come from somewhere. Add an account first.
            </p>
            <Link href="/accounts/new" className={buttonVariants({ size: "full" })}>
              Add an account
            </Link>
          </CardBody>
        </Card>
      </div>
    );
  }

  const habits = mergeEntryHabits(shortcuts, learnEntryHabits(history, categories));
  const categoryUsage = countCategoryUsage(history);
  const accountHabits = learnAccountHabits(history);
  const resolvedHabit = resolveEntryHabit(habits, habit);
  const initialHabit =
    resolvedHabit && (resolvedHabit.type === "expense" || resolvedHabit.type === "income")
      ? resolvedHabit
      : null;
  const initialMode =
    initialHabit?.type === "income" || initialHabit?.type === "expense"
      ? initialHabit.type
      : type === "income" || type === "transfer"
        ? type
        : "expense";

  return (
    <div className="page-enter">
      {!isDemoMode() ? (
        <div className="mb-3 flex justify-end gap-2">
          <Link href="/add/statement" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            From statement
          </Link>
          {isScreenshotImportConfigured() ? (
            <Link href="/add/screenshot" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              From screenshot
            </Link>
          ) : null}
        </div>
      ) : null}
      <AddEntry
        key={`${initialMode}:${initialHabit ? entryHabitKey(initialHabit) : ""}`}
        initialMode={initialMode}
        initialHabit={initialHabit}
        accounts={accounts}
        categories={categories}
        habits={habits}
        categoryUsage={categoryUsage}
        accountHabits={accountHabits}
        mainAccountIds={mainAccountIds}
        rate={rate}
        readOnly={isDemoMode()}
        timezone={validTimezone(profile?.timezone)}
        initialDate={calendarDate(new Date(), validTimezone(profile?.timezone))}
      />
    </div>
  );
}

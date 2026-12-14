import { notFound, redirect } from "next/navigation";

import { EditTransactionForm } from "@/components/edit-transaction-form";
import { requireUser } from "@/lib/auth";
import { listAccountBalances, listMainAccountIds } from "@/lib/data/accounts";
import { getProfile, listCategories } from "@/lib/data/reference";
import { getTransaction, listEntryHabitLines } from "@/lib/data/transactions";
import { learnAccountHabits } from "@/lib/domain/account-habits";
import { countCategoryUsage } from "@/lib/domain/entry-habits";

export default async function EditTransactionPage(props: {
  params: Promise<{ id: string }>;
}) {
  const [, { id }] = await Promise.all([requireUser(), props.params]);
  const [transaction, accounts, categories, profile, history, mainAccountIds] = await Promise.all([
    getTransaction(id),
    listAccountBalances(),
    listCategories(),
    getProfile(),
    // The same habits the Add screen learns from, so both offer accounts and
    // categories in the same order.
    listEntryHabitLines(200),
    listMainAccountIds(),
  ]);

  // Row Level Security means someone else's row reads as missing.
  if (!transaction) notFound();

  // A transfer leg has a counterpart that must stay balanced, so it cannot be
  // amended as a standalone transaction: migration 0004 would refuse the commit.
  // Sent back rather than shown a form that cannot save.
  if (transaction.type === "transfer") redirect("/transactions");

  return (
    <div className="page-enter">
      <EditTransactionForm
        transaction={transaction}
        accounts={accounts}
        categories={categories}
        accountHabits={learnAccountHabits(history)}
        categoryUsage={countCategoryUsage(history)}
        mainAccountIds={mainAccountIds}
        timezone={profile?.timezone}
      />
    </div>
  );
}

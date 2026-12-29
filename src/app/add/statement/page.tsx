import { StatementImport } from "@/components/statement-import";
import { Card, CardBody } from "@/components/ui/card";
import { isDemoMode } from "@/lib/auth";
import { listAccountBankNumbers, listActiveAccountBalances } from "@/lib/data/accounts";
import { listCategories } from "@/lib/data/reference";

/**
 * Adding entries from ABA Bank PDF account statements.
 *
 * Parsed deterministically on the server with no AI key required, so any
 * signed-in user can upload PDF statements and review entries before saving.
 */
export default async function StatementImportPage() {
  if (isDemoMode()) {
    return (
      <Card>
        <CardBody className="space-y-2 text-center">
          <p className="text-ink text-sm font-semibold">Statement import is not available</p>
          <p className="text-ink-muted text-sm">
            Connect Supabase and sign in to import PDF bank statements.
          </p>
        </CardBody>
      </Card>
    );
  }

  const [accounts, categories, bankNumbers] = await Promise.all([
    listActiveAccountBalances(),
    listCategories(),
    listAccountBankNumbers(),
  ]);

  return (
    <div className="page-enter">
      <StatementImport accounts={accounts} categories={categories} bankNumbers={bankNumbers} />
    </div>
  );
}

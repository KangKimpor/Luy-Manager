import { ScreenshotImport } from "@/components/screenshot-import";
import { Card, CardBody } from "@/components/ui/card";
import { isScreenshotImportConfigured } from "@/lib/ai/screenshot-reader";
import { isDemoMode } from "@/lib/auth";
import { listActiveAccountBalances } from "@/lib/data/accounts";
import { listCategories } from "@/lib/data/reference";

/**
 * Adding entries from bank screenshots.
 *
 * Offered only where it can finish: with a model key to read the screenshot and
 * a real ledger to save into. Demo mode has neither a key worth spending nor
 * anywhere to save, so it explains instead of failing halfway.
 */
export default async function ScreenshotImportPage() {
  if (!isScreenshotImportConfigured() || isDemoMode()) {
    return (
      <Card>
        <CardBody className="space-y-2 text-center">
          <p className="text-ink text-sm font-semibold">Screenshot import is not available</p>
          <p className="text-ink-muted text-sm">
            It needs a signed-in account and a Groq API key on the server.
          </p>
        </CardBody>
      </Card>
    );
  }

  const [accounts, categories] = await Promise.all([listActiveAccountBalances(), listCategories()]);

  return (
    <div className="page-enter">
      <ScreenshotImport accounts={accounts} categories={categories} />
    </div>
  );
}

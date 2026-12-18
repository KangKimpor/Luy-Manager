/**
 * Turning lines read from a bank screenshot into entries to review.
 *
 * Pure: the model call and every database read happen elsewhere, so the rules
 * that decide what gets saved (which account, which category, what is a
 * duplicate) are testable without either.
 */

/** An existing ledger entry a screenshot line might repeat. */
export interface ImportCandidate {
  id: string;
  accountId: string;
  /** Signed minor units, as stored. */
  amount: number;
  occurredAt: string;
  notes: string | null;
}

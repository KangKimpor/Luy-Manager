"use client";

import { useState } from "react";

import { setMainAccount } from "@/app/actions/accounts";
import { withActionFeedback } from "@/lib/action-feedback";

/**
 * The person's main accounts, toggled from the account sheet.
 *
 * The star answers immediately and the save follows, so choosing main accounts
 * never waits on the network; a refused save puts the star back and says why.
 * Without persistence (sample data) the choice still works for the session, so
 * the feature can be tried before connecting an account.
 */
export function useMainAccounts(initial: readonly string[], persist: boolean) {
  const [mainIds, setMainIds] = useState<readonly string[]>(initial);
  const [mainError, setMainError] = useState<string | null>(null);

  async function toggleMain(id: string) {
    const next = !mainIds.includes(id);
    const apply = (main: boolean) =>
      setMainIds((current) => (main ? [...current.filter((item) => item !== id), id] : current.filter((item) => item !== id)));
    apply(next);
    setMainError(null);
    if (!persist) return;

    const result = await withActionFeedback(
      () => setMainAccount(id, next),
      "Could not confirm the main account. Reload to check it.",
    );
    if (!result.ok) {
      apply(!next);
      setMainError(result.error);
    }
  }

  return { mainIds, toggleMain, mainError };
}

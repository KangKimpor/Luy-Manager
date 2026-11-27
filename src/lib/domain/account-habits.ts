import type { AccountBalance, EntryHabitLine } from "./types";

/**
 * Which wallet a person reaches for, learned from their own recent entries.
 *
 * With a dozen accounts, the entry screen cannot show them all at once, so the
 * order decides how many taps an entry costs. Catalogue order (or the order the
 * accounts were created) puts a savings account nobody spends from ahead of the
 * cash wallet used five times a day. Ranking by recent use puts the likely
 * account under the thumb, and the default selection becomes the right one most
 * of the time, which is the cheapest tap of all: none.
 *
 * Each role is ranked separately because the answer differs: salary arrives in
 * a bank account, coffee leaves from cash, and a transfer's source and
 * destination are rarely the same wallet.
 */

export type AccountRole = "expense" | "income" | "from" | "to";

export interface AccountHabits {
  /** Recency-weighted use per role, keyed by account id. */
  scores: Record<AccountRole, Record<string, number>>;
  /** For each transfer source, the destination it most often sends to. */
  partners: Record<string, string>;
}

/**
 * Each older entry counts a little less, so a wallet used daily last month does
 * not outrank the one that replaced it this week. 0.97 halves a line's weight
 * after about 23 entries, a week or two of ordinary spending.
 */
const RECENCY_DECAY = 0.97;

export const NO_ACCOUNT_HABITS: AccountHabits = {
  scores: { expense: {}, income: {}, from: {}, to: {} },
  partners: {},
};

/** Lines arrive newest first, which is the order `listEntryHabitLines` returns. */
export function learnAccountHabits(lines: readonly EntryHabitLine[]): AccountHabits {
  const scores: AccountHabits["scores"] = { expense: {}, income: {}, from: {}, to: {} };
  const legs = new Map<string, { from?: string; to?: string; weight: number }>();

  lines.forEach((line, index) => {
    const weight = RECENCY_DECAY ** index;
    const role = roleOf(line);
    if (role) scores[role][line.accountId] = (scores[role][line.accountId] ?? 0) + weight;

    if (line.type === "transfer" && line.transferGroupId) {
      const pair = legs.get(line.transferGroupId) ?? { weight };
      if (line.amount < 0) pair.from = line.accountId;
      else pair.to = line.accountId;
      legs.set(line.transferGroupId, pair);
    }
  });

  const routes = new Map<string, Map<string, number>>();
  for (const { from, to, weight } of legs.values()) {
    if (!from || !to || from === to) continue;
    const destinations = routes.get(from) ?? new Map<string, number>();
    destinations.set(to, (destinations.get(to) ?? 0) + weight);
    routes.set(from, destinations);
  }

  const partners: Record<string, string> = {};
  for (const [from, destinations] of routes) {
    let best: [string, number] | null = null;
    for (const entry of destinations) {
      if (!best || entry[1] > best[1]) best = entry;
    }
    if (best) partners[from] = best[0];
  }

  return { scores, partners };
}

function roleOf(line: EntryHabitLine): AccountRole | null {
  if (line.type === "transfer") return line.amount < 0 ? "from" : "to";
  if (line.type === "expense") return "expense";
  // A refund lands where income does: money coming back into a wallet.
  if (line.type === "income" || line.type === "refund") return "income";
  return null;
}

/**
 * Accounts in the order they should be offered for a role.
 *
 * The person's main accounts lead, because a stated preference beats an
 * inferred one. Within and after them, use leads. Accounts with no use in this
 * role fall back to overall activity, then the person's own sort order, so a
 * brand-new ledger still shows the accounts they arranged first.
 */
export function rankAccounts(
  accounts: readonly AccountBalance[],
  habits: AccountHabits,
  role: AccountRole,
  mainIds: readonly string[] = [],
): AccountBalance[] {
  const scores = habits.scores[role];
  const main = new Set(mainIds);
  return [...accounts].sort(
    (a, b) =>
      Number(main.has(b.accountId)) - Number(main.has(a.accountId)) ||
      (scores[b.accountId] ?? 0) - (scores[a.accountId] ?? 0) ||
      (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? "") ||
      b.transactionCount - a.transactionCount ||
      a.sortOrder - b.sortOrder,
  );
}

/**
 * Where a transfer from this account usually goes, if it has a habit.
 *
 * Without one, prefer an account in the other currency, the commonest reason to
 * move money here (topping up riel from dollars), then the most-used destination.
 */
export function usualDestination(
  accounts: readonly AccountBalance[],
  habits: AccountHabits,
  fromId: string,
): AccountBalance | undefined {
  const others = accounts.filter((account) => account.accountId !== fromId);
  const partner = habits.partners[fromId];
  const habitual = partner ? others.find((account) => account.accountId === partner) : undefined;
  if (habitual) return habitual;

  const from = accounts.find((account) => account.accountId === fromId);
  const ranked = rankAccounts(others, habits, "to");
  return (
    ranked.find((account) => (habits.scores.to[account.accountId] ?? 0) > 0) ??
    ranked.find((account) => account.currency !== from?.currency) ??
    ranked[0]
  );
}

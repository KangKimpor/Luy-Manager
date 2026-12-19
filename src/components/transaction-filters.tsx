"use client";

import { Search, X } from "@/components/app-icon-ui";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";

import type { AccountBalance, Category } from "@/lib/domain/types";
import { activityHref, type ActivityParams } from "@/lib/activity-url";
import { ChipScroll } from "@/components/chip-scroll";
import { categoryLabel, groupedCategories } from "@/lib/domain/categories";

/**
 * Filters for the ledger view.
 *
 * Every change navigates rather than mutating local state, so the filtered view is
 * a real URL: shareable, bookmarkable, and correct under the back button. The
 * server does the filtering, which is also why there is no client-side list to keep
 * in sync.
 *
 * Search runs as you type, after a short pause, the way a search field does
 * everywhere else, so there is no separate button to find and tap. Typing
 * replaces the URL rather than pushing one per pause, so Back leaves Activity
 * instead of stepping through every prefix of the word.
 */

/** Long enough to skip mid-word keystrokes, short enough to feel immediate. */
const SEARCH_PAUSE_MS = 220;

const TYPE_CHIPS = [
  { value: "", label: "All" },
  { value: "expense", label: "Spending" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfers" },
] as const;

export function TransactionFilters({
  accounts,
  categories,
  month,
  selected,
}: {
  accounts: readonly AccountBalance[];
  categories: readonly Category[];
  month: string;
  selected: ActivityParams;
}) {
  const router = useRouter();
  const [prevQuery, setPrevQuery] = useState(selected.q ?? "");
  const [search, setSearch] = useState(selected.q ?? "");
  const [pending, startTransition] = useTransition();
  const [optimistic, select] = useOptimistic<Record<string, string | undefined>, Record<string, string | undefined>>(
    { ...selected, month }, (current, patch) => ({ ...current, ...patch }),
  );
  const categoryGroups = useMemo(() => groupedCategories(categories), [categories]);

  // Keep the search input aligned when the URL changes externally (back/forward or clear links).
  const incomingQuery = selected.q ?? "";
  if (prevQuery !== incomingQuery) {
    setPrevQuery(incomingQuery);
    setSearch(incomingQuery);
  }

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
  }, []);

  /** Rebuild the URL with one filter changed, dropping the page. */
  function go(patch: Record<string, string | undefined>, replace = false) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    startTransition(() => {
      select(patch);
      const href = activityHref(optimistic, patch);
      if (replace) router.replace(href, { scroll: false });
      else router.push(href);
    });
  }

  function searchAfterPause(value: string) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const q = value.trim() === "" ? undefined : value.trim();
    if (q === (optimistic.q ?? undefined)) return;
    searchTimer.current = setTimeout(() => go({ q }, true), SEARCH_PAUSE_MS);
  }

  const hasFilters = Boolean(
    optimistic.account || optimistic.category || optimistic.type || optimistic.q,
  );

  return (
    <div className="space-y-2.5" aria-busy={pending}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          go({ q: search.trim() === "" ? undefined : search.trim() });
        }}
        role="search"
        className="flex items-center gap-2"
      >
        <div className="search-wrap">
          <span className="search-icon">
            <Search size={16} aria-hidden="true" />
          </span>
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              searchAfterPause(event.target.value);
            }}
            enterKeyHint="search"
            placeholder="Search notes"
            aria-label="Search notes"
            className="search-input"
          />
          {search ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                if (optimistic.q) go({ q: undefined });
              }}
              aria-label="Clear search"
              className="search-clear-btn"
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </form>

      <ChipScroll role="group" aria-label="Filter transactions">
        {TYPE_CHIPS.map((chip) => {
          const active = (optimistic.type ?? "") === chip.value;
          return (
            <button
              key={chip.value || "all"}
              type="button"
              aria-pressed={active}
              onClick={() => go({ type: chip.value || undefined })}
              className="filter-chip"
            >
              {chip.label}
            </button>
          );
        })}

        <select
          value={optimistic.category ?? ""}
          onChange={(event) => go({ category: event.target.value || undefined })}
          aria-label="Filter by category"
          className={optimistic.category ? "filter-chip bg-brand text-on-action pr-3" : "filter-chip pr-3"}
        >
          <option value="">All categories</option>
          <option value="none">Uncategorised</option>
          {categoryGroups.map((group) => (
            <optgroup key={group.name} label={group.name}>
              {group.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryLabel(category)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <select
          value={optimistic.account ?? ""}
          onChange={(event) => go({ account: event.target.value || undefined })}
          aria-label="Filter by account"
          className={optimistic.account ? "filter-chip bg-brand text-on-action pr-3" : "filter-chip pr-3"}
        >
          <option value="">All accounts</option>
          {accounts.map((account) => (
            <option key={account.accountId} value={account.accountId}>
              {account.name}
            </option>
          ))}
        </select>

        {hasFilters ? (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              go({ account: undefined, category: undefined, type: undefined, q: undefined });
            }}
            className="filter-chip text-brand"
          >
            <X size={13} aria-hidden="true" />
            Clear
          </button>
        ) : null}
      </ChipScroll>

      {pending ? (
        <p role="status" data-pending={pending || undefined} className="pending-status text-brand px-1 text-xs">
          Updating activity...
        </p>
      ) : null}
    </div>
  );
}

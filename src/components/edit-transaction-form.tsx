"use client";

import { Check, Trash2 } from "@/components/app-icon";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import {
  AmountDisplay,
  AmountKeypad,
  formatKeypadAmount,
  type KeypadKey,
  parseKeypadAmount,
  pressAmountKey,
} from "@/components/amount-keypad";
import { accountChoiceOf, HorizontalChoiceRow } from "@/components/entry-choice-picker";
import { confirmSaved } from "@/components/haptics";
import { CurrencyBadge, MoneyAmount } from "@/components/money-amount";
import { TransactionDateField } from "@/components/transaction-date-field";
import { useMainAccounts } from "@/components/use-main-accounts";
import { Button } from "@/components/ui/button";
import { deleteTransaction, updateTransaction } from "@/app/actions/transactions";
import { withActionFeedback } from "@/lib/action-feedback";
import { calendarDate, isCalendarDate, transactionDate } from "@/lib/calendar";
import { type AccountHabits, NO_ACCOUNT_HABITS, rankAccounts } from "@/lib/domain/account-habits";
import {
  categoryGroup,
  categoryIconKey,
  categoryKeywords,
  categoryLabel,
} from "@/lib/domain/categories";
import { amountToRawString } from "@/lib/domain/entry-habits";
import type { AccountBalance, Category, Transaction, TransactionType } from "@/lib/domain/types";
import { money } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * Amending a transaction, on the same surface that created it.
 *
 * Editing used to be a separate long form with its own pickers, so a correction
 * meant learning a second layout and expanding inline lists to reach an account.
 * It now mirrors Add: type at the top, the figure, an account rail, category
 * tiles, note and date, the keypad and Save, all on one screen. The muscle
 * memory carries over, and every field is one tap.
 *
 * The prefilled amount behaves like selected text: the first key replaces it,
 * the way retyping a selected figure does anywhere else, so changing $5.00 to
 * $6.00 is "6, Save" rather than four deletes first.
 *
 * The account may be changed, but only to one holding the same currency. An account
 * is single-currency and the amount is denominated in it, so moving a transaction
 * between currencies would silently reinterpret the figure: 12,000 riel becoming
 * $120.
 */

const EDITABLE_TYPES = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "refund", label: "Refund" },
  { value: "adjustment", label: "Adjust" },
] as const;

type EditableType = (typeof EDITABLE_TYPES)[number]["value"];

const NO_MAIN_ACCOUNTS: readonly string[] = [];

/** How many category tiles sit beside More. Matches the Add screen. */
const CATEGORY_TILE_LIMIT = 4;

function categoryChoiceOf(category: Category) {
  return {
    id: category.id,
    label: categoryLabel(category),
    group: categoryGroup(category),
    icon: categoryIconKey(category),
    keywords: categoryKeywords(category),
  };
}

export function EditTransactionForm({
  transaction,
  accounts,
  categories,
  accountHabits = NO_ACCOUNT_HABITS,
  categoryUsage,
  mainAccountIds = NO_MAIN_ACCOUNTS,
  timezone = "Asia/Phnom_Penh",
}: {
  transaction: Transaction;
  accounts: readonly AccountBalance[];
  categories: readonly Category[];
  accountHabits?: AccountHabits;
  /** How often each category is picked, so the visible tiles are the ones this person uses. */
  categoryUsage?: Readonly<Record<string, number>>;
  /** Starred main accounts, offered first. */
  mainAccountIds?: readonly string[];
  timezone?: string;
}) {
  const router = useRouter();
  const currency = transaction.currency;
  const original = money(Math.abs(transaction.amount), currency);
  const initialDate = calendarDate(new Date(transaction.occurredAt), timezone);
  const today = calendarDate(new Date(), timezone);

  const [type, setType] = useState<TransactionType>(transaction.type);
  const [accountId, setAccountId] = useState(transaction.accountId);
  const [raw, setRaw] = useState(() => amountToRawString(original));
  // True until the first key, while typing replaces the figure instead of extending it.
  const [pristine, setPristine] = useState(true);
  const [categoryId, setCategoryId] = useState<string | null>(transaction.categoryId);
  const [notes, setNotes] = useState(transaction.notes ?? "");
  const [date, setDate] = useState(initialDate);
  const [pending, setPending] = useState<"save" | "delete" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = useMemo(() => parseKeypadAmount(raw, currency), [raw, currency]);
  const amountChanged = amount.minor !== original.minor;

  // Same currency only, for the reason above. A closed account is offered only if
  // this entry already sits in it, so the current state is always visible.
  const role = type === "income" || type === "refund" ? "income" : "expense";
  const { mainIds, toggleMain, mainError } = useMainAccounts(mainAccountIds, true);
  const accountChoices = useMemo(
    () =>
      rankAccounts(
        accounts.filter(
          (account) =>
            account.currency === currency &&
            (account.isActive || account.accountId === transaction.accountId),
        ),
        accountHabits,
        role,
        mainIds,
      ).map(accountChoiceOf),
    [accounts, accountHabits, currency, role, transaction.accountId, mainIds],
  );

  const relevantCategories = useMemo(
    () => categories.filter((category) => category.appliesTo.includes(type)),
    [categories, type],
  );
  const categoryChoices = useMemo(() => relevantCategories.map(categoryChoiceOf), [relevantCategories]);
  const categoryTiles = useMemo(() => {
    const usage = categoryUsage ?? {};
    const ranked = [...relevantCategories].sort(
      (a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.sortOrder - b.sortOrder,
    );
    const tiles = ranked.slice(0, CATEGORY_TILE_LIMIT);
    // The entry's own category always shows, so what is set is visible without opening More.
    const selected = relevantCategories.find((category) => category.id === categoryId);
    if (selected && !tiles.includes(selected)) {
      tiles.pop();
      tiles.unshift(selected);
    }
    return tiles.map(categoryChoiceOf);
  }, [categoryId, categoryUsage, relevantCategories]);

  const canSave = pending === null && amount.minor > 0 && accountId !== "" && isCalendarDate(date);

  const press = useCallback(
    (key: KeypadKey) => {
      setError(null);
      setConfirmDelete(false);
      if (pristine) {
        setPristine(false);
        // Backspace on a selection clears it; any other key starts the new figure.
        setRaw(key === "del" ? "" : pressAmountKey("", key, currency));
        return;
      }
      setRaw((current) => pressAmountKey(current, key, currency));
    },
    [currency, pristine],
  );

  function changeType(next: EditableType) {
    if (next === type) return;
    setType(next);
    // Keep the category when it still applies, rather than making the person pick it again.
    if (categoryId && !categories.some((category) => category.id === categoryId && category.appliesTo.includes(next))) {
      setCategoryId(null);
    }
  }

  function leave() {
    // Return to wherever the edit was opened from: Home, Activity or an account.
    if (window.history.length > 1) router.back();
    else router.push("/transactions");
  }

  async function handleSave() {
    if (!canSave) return;
    setPending("save");
    setError(null);

    let instant: string;
    try {
      instant = date === initialDate ? transaction.occurredAt : transactionDate(date, timezone).toISOString();
    } catch (cause) {
      setPending(null);
      setError(cause instanceof Error ? cause.message : "Choose a valid date.");
      return;
    }

    const result = await withActionFeedback(
      () =>
        updateTransaction({
          id: transaction.id,
          accountId,
          type: type as EditableType,
          amount: raw.trim(),
          currency,
          categoryId,
          notes: notes.trim() === "" ? null : notes.trim(),
          occurredAt: instant,
        }),
      "Could not confirm the save. Check Activity before trying again.",
    );

    if (!result.ok) {
      setPending(null);
      setError(result.error);
      return;
    }

    confirmSaved();
    leave();
  }

  async function handleDelete() {
    if (pending) return;
    // A two-step tap instead of a modal: the button itself asks, in place, and
    // tapping anything else cancels. Deleting is soft, so Activity can restore it.
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setPending("delete");
    setError(null);
    const result = await withActionFeedback(
      () => deleteTransaction(transaction.id),
      "Reload Activity to check whether it was deleted.",
    );
    if (!result.ok) {
      setPending(null);
      setConfirmDelete(false);
      setError(result.error);
      return;
    }
    leave();
  }

  const hint = amountChanged && amount.minor > 0 ? (
    <>
      Was <MoneyAmount amount={original} />
    </>
  ) : null;

  return (
    <div className="add-screen-shell mx-auto max-w-2xl" aria-busy={pending !== null}>
      <div
        className="segmented-control segmented-control-four segmented-control-full shrink-0"
        role="group"
        aria-label="Type"
      >
        {EDITABLE_TYPES.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={type === option.value}
            onClick={() => changeType(option.value)}
            className={cn(
              "relative z-10 min-h-8 text-[13px] leading-[18px] tracking-[-0.006em] whitespace-nowrap",
              type === option.value ? "text-ink font-semibold" : "text-ink-muted font-medium",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="add-form-col">
        <fieldset disabled={pending !== null} className="add-form-fieldset disabled:opacity-70">
          <AmountDisplay
            amount={amount}
            raw={raw}
            blank={raw === ""}
            label="Amount"
            selected={pristine && amount.minor > 0}
            tone={type === "income" || type === "refund" ? "inflow" : "outflow"}
            hint={hint}
            errorText={error ?? mainError}
            onAmountChange={(next) => {
              setRaw(next);
              setPristine(false);
              setError(null);
            }}
            trailing={<CurrencyBadge currency={currency} />}
          />

          <HorizontalChoiceRow
            label="Account"
            collection="accounts"
            leadingCaption={role === "income" ? "Into" : "From"}
            rowOptions={accountChoices}
            selectedId={accountId}
            onSelect={(id) => {
              if (id) setAccountId(id);
              setConfirmDelete(false);
            }}
            triggerLabel="All accounts"
            searchLabel="Search accounts"
            mainIds={mainIds}
            onToggleMain={toggleMain}
          />

          <HorizontalChoiceRow
            label="Category"
            collection="categories"
            rowOptions={categoryTiles}
            dialogOptions={categoryChoices}
            selectedId={categoryId}
            allowClear
            clearLabel="Clear category"
            onSelect={(id) => {
              setCategoryId(id);
              setConfirmDelete(false);
            }}
            triggerLabel="All categories"
            searchLabel="Search categories"
          />

          <div className="flex shrink-0 items-center gap-2">
            <input
              type="text"
              aria-label="Note"
              maxLength={500}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Note (optional)"
              className="field-input h-11 min-w-0 flex-1 text-sm"
            />
            <TransactionDateField compact value={date} today={today} onChange={setDate} />
          </div>

          <AmountKeypad currency={currency} raw={pristine ? "" : raw} onPress={press} />
        </fieldset>

        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={handleDelete}
            onBlur={() => setConfirmDelete(false)}
            disabled={pending !== null}
            aria-label={confirmDelete ? "Confirm delete" : "Delete this transaction"}
            className={cn("edit-delete-btn", confirmDelete && "is-confirming")}
          >
            <Trash2 size={18} aria-hidden="true" />
            {confirmDelete ? <span>{pending === "delete" ? "Deleting..." : "Delete"}</span> : null}
          </button>
          <Button
            loading={pending === "save"}
            size="full"
            disabled={!canSave}
            onClick={handleSave}
            className="add-save-btn min-w-0 flex-1"
          >
            {pending !== "save" ? <Check size={18} aria-hidden="true" /> : null}
            {pending === "save"
              ? "Saving..."
              : amountChanged && amount.minor > 0
                ? `Save ${formatKeypadAmount(raw.replace(/\.$/, ""), currency)}`
                : "Save changes"}
          </Button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";

import Link from "next/link";

import {
  extractAndPrepareStatement,
  saveImport,
  updateStatementsAutomatically,
  type AutoUpdateResult,
  type StatementSummary,
} from "@/app/actions/screenshot-import";
import { ChevronDown } from "@/components/app-icon";
import { LoaderCircle, TriangleAlert } from "@/components/app-icon-shell";
import { Check, CheckCircle2, FileSpreadsheet } from "@/components/app-icon-ui";
import { CategoryIcon, categoryColorToken, RowIconTile } from "@/components/category-icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { withActionFeedback } from "@/lib/action-feedback";
import { calendarDateTimeToInstant, isCalendarDate } from "@/lib/calendar";
import { formatBankNumber } from "@/lib/domain/accounts";
import { categoryLabel } from "@/lib/domain/categories";
import { PDF_MAX_BYTES } from "@/lib/domain/pdf-text";
import { fallbackCategoryFor } from "@/lib/domain/screenshot-import";
import type { ExtractedLine, ImportDraft } from "@/lib/domain/screenshot-import";
import { signedAmount } from "@/lib/domain/transactions";
import type { AccountBalance, Category } from "@/lib/domain/types";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const BANK_TIMEZONE = "Asia/Phnom_Penh";
const MAX_SAVE_ENTRIES = 500;

interface StatementRow {
  draft: ImportDraft;
  line: ExtractedLine;
  occurredAt: string;
  problem: string | null;
  duplicate: boolean;
  include: boolean;
  accountId: string | null;
  categoryId: string | null;
  accountTouched: boolean;
  categoryTouched: boolean;
}

const SECTION_DAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: BANK_TIMEZONE,
});

const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: BANK_TIMEZONE,
});

const SHORT_TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: BANK_TIMEZONE,
});

function entryCount(count: number): string {
  return `${count} ${count === 1 ? "entry" : "entries"}`;
}

function formatSectionDate(isoDate: string): string {
  if (!isCalendarDate(isoDate)) return isoDate;
  try {
    return SECTION_DAY.format(calendarDateTimeToInstant(`${isoDate}T12:00`, BANK_TIMEZONE));
  } catch {
    return isoDate;
  }
}

function formatShortDay(isoDate: string): string {
  if (!isCalendarDate(isoDate)) return isoDate;
  try {
    return SHORT_DAY.format(calendarDateTimeToInstant(`${isoDate}T12:00`, BANK_TIMEZONE));
  } catch {
    return isoDate;
  }
}

function isDuplicateForAccount(draft: ImportDraft, accountId: string | null): boolean {
  if (!accountId) return false;
  if (draft.duplicateAccountIds !== undefined) {
    return draft.duplicateAccountIds.includes(accountId);
  }
  return draft.accountId === accountId && draft.duplicate;
}

function withAccountSelection(row: StatementRow, nextAccountId: string | null): StatementRow {
  const duplicate = isDuplicateForAccount(row.draft, nextAccountId);
  // Switching accounts re-evaluates duplicate safety: already-added rows untick
  // automatically so prior bulk Select-all taps cannot accidentally re-add them.
  const include = row.problem !== null ? false : !duplicate;
  return {
    ...row,
    accountId: nextAccountId,
    accountTouched: true,
    duplicate,
    include,
  };
}

function toRows(drafts: readonly ImportDraft[]): StatementRow[] {
  return drafts.map((draft) => ({
    draft,
    line: draft.line,
    occurredAt: draft.occurredAt,
    problem: draft.problem,
    duplicate: draft.duplicate,
    include: draft.include,
    accountId: draft.accountId,
    categoryId: draft.categoryId,
    accountTouched: false,
    categoryTouched: false,
  }));
}

/**
 * Add entries from ABA Bank PDF account statements.
 *
 * Parses statements deterministically on the server, verifies opening and
 * ending balances, and matches each statement's bank account number to a
 * remembered account (or asks for an explicit link once). Linked statements
 * can update the ledger automatically; unlinked or unbalanced ones go
 * through the review list first.
 */
export function StatementImport({
  accounts,
  categories,
  bankNumbers = {},
}: {
  accounts: AccountBalance[];
  categories: Category[];
  bankNumbers?: Readonly<Record<string, string>>;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [statements, setStatements] = useState<StatementSummary[]>([]);
  const [rows, setRows] = useState<StatementRow[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hideDuplicates, setHideDuplicates] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoResult, setAutoResult] = useState<AutoUpdateResult | null>(null);

  const categoriesById = useMemo(
    () => Object.fromEntries(categories.map((category) => [category.id, category])),
    [categories],
  );
  const accountsById = useMemo(
    () => Object.fromEntries(accounts.map((account) => [account.accountId, account])),
    [accounts],
  );

  async function readFiles(files: File[]) {
    if (files.length === 0) return;
    setProblems([]);
    setSaveError(null);
    setStatements([]);
    setRows(null);
    setHideDuplicates(false);
    setStatus(files.length === 1 ? "Reading PDF statement..." : `Reading ${files.length} PDF statements...`);

    const failures: string[] = [];
    const parsedStatements: StatementSummary[] = [];
    const mergedDrafts: ImportDraft[] = [];
    const seenKeys = new Set<string>();

    for (const file of files) {
      if (file.size === 0) {
        failures.push(`${file.name}: That PDF file is empty.`);
        continue;
      }
      if (file.size > PDF_MAX_BYTES) {
        failures.push(`${file.name}: That PDF is too large. Try a statement under 4 MB.`);
        continue;
      }

      const form = new FormData();
      form.set("statement", file);
      const result = await withActionFeedback(
        () => extractAndPrepareStatement(form),
        "Could not read this statement.",
      );
      if (!result.ok) {
        failures.push(`${file.name}: ${result.error}`);
        continue;
      }
      parsedStatements.push(result.data.statement);
      for (const draft of result.data.drafts) {
        if (seenKeys.has(draft.key)) continue;
        seenKeys.add(draft.key);
        mergedDrafts.push(draft);
      }
    }

    setStatus(null);
    setProblems(failures);
    if (mergedDrafts.length === 0) {
      if (failures.length === 0) {
        setProblems(["No transactions were found in those PDF statements."]);
      }
      return;
    }

    setStatements(parsedStatements);
    setRows(toRows(mergedDrafts));
  }

  /**
   * One-step update for statements whose bank account is already linked:
   * the server checks balances, skips entries already in the ledger, and
   * saves everything new. No review list, nothing ticked by hand.
   */
  async function readFilesAuto(files: File[]) {
    if (files.length === 0 || autoBusy) return;
    setAutoBusy(true);
    setAutoResult(null);
    setProblems([]);
    setSaveError(null);

    const form = new FormData();
    for (const file of files) form.append("statements", file);
    const result = await withActionFeedback(
      () => updateStatementsAutomatically(form),
      "Could not update from those statements.",
    );
    setAutoBusy(false);
    if (!result.ok) {
      setProblems([result.error]);
      return;
    }
    setAutoResult(result.data);
    if (result.data.created > 0) router.refresh();
  }

  function updateRow(key: string, change: Partial<StatementRow>) {
    setRows(
      (current) =>
        current?.map((row) => {
          if (row.draft.key !== key) return row;
          if (change.accountId !== undefined) {
            return withAccountSelection(row, change.accountId);
          }
          return { ...row, ...change };
        }) ?? null,
    );
  }

  /** Apply one account selection to every row sharing a statement's bank account number. */
  function assignAccountForStatement(accountNumber: string, accountId: string) {
    const nextAccountId = accountId || null;
    setRows(
      (current) =>
        current?.map((row) =>
          row.line.accountNumber === accountNumber ? withAccountSelection(row, nextAccountId) : row,
        ) ?? null,
    );
  }

  function toggleAllSelectable() {
    if (!rows) return;
    const selectable = rows.filter((row) => row.problem === null && (!hideDuplicates || !row.duplicate));
    const allSelected = selectable.length > 0 && selectable.every((row) => row.include);
    const ids = new Set(selectable.map((row) => row.draft.key));
    setRows(
      rows.map((row) => (ids.has(row.draft.key) ? { ...row, include: !allSelected } : row)),
    );
  }

  const visibleRows = useMemo(() => {
    if (!rows) return [];
    return hideDuplicates ? rows.filter((row) => !row.duplicate) : rows;
  }, [rows, hideDuplicates]);

  // Save only what is currently visible and ticked so hiding duplicates never saves hidden rows.
  const ticked = visibleRows.filter((row) => row.include);
  const duplicateCount = rows?.filter((row) => row.duplicate).length ?? 0;
  const missingCategoryCount = ticked.filter((row) => !row.categoryId).length;
  const missingAccountCount = ticked.filter((row) => !row.accountId).length;
  const tooManySelected = ticked.length > MAX_SAVE_ENTRIES;
  // A missing category no longer blocks the save: the row goes to the generic
  // category for its type (see save below), so a whole statement can post at once.
  const incomplete = missingAccountCount > 0 || tooManySelected;
  const selectableVisible = visibleRows.filter((row) => row.problem === null);
  const allVisibleSelected =
    selectableVisible.length > 0 && selectableVisible.every((row) => row.include);

  const groupedSections = useMemo(() => {
    const byDate = new Map<string, StatementRow[]>();
    for (const row of visibleRows) {
      const dateKey = row.line.date;
      const list = byDate.get(dateKey);
      if (list) list.push(row);
      else byDate.set(dateKey, [row]);
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, sectionRows]) => ({
        date,
        label: formatSectionDate(date),
        rows: sectionRows,
      }));
  }, [visibleRows]);

  async function save() {
    if (saving || ticked.length === 0 || incomplete) return;
    setSaving(true);
    setSaveError(null);
    const result = await withActionFeedback(
      () =>
        saveImport(
          ticked.map((row) => ({
            key: row.draft.key,
            accountId: row.accountId!,
            categoryId: row.categoryId ?? fallbackCategoryFor(row.draft.type, categories)?.id ?? null,
            line: row.line,
          })),
          { source: "statement" },
        ),
      "Could not confirm the save. Check Activity before trying again.",
    );
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.error);
      return;
    }
    router.push("/transactions");
  }

  const busy = status !== null;

  const fileInput = (
    labelText: string,
    variant: "primary" | "secondary" | "ghost",
    size: "full" | "sm",
    mode: "review" | "auto" = "review",
  ) => (
    <label
      className={cn(
        buttonVariants({ variant, size }),
        "cursor-pointer select-none focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2 focus-within:ring-offset-surface",
      )}
    >
      {labelText}
      <input
        type="file"
        accept="application/pdf,.pdf"
        multiple
        aria-label={mode === "auto" ? "Update automatically from PDF statements" : "Choose PDF statements"}
        className="sr-only"
        disabled={busy || saving || autoBusy}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (mode === "auto") void readFilesAuto(files);
          else void readFiles(files);
        }}
      />
    </label>
  );

  return (
    <div
      className={cn("space-y-5", rows ? "pb-44" : "pb-16")}
      onDragOver={(event) => {
        if (busy || saving) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (busy || saving) return;
        const dropped = [...event.dataTransfer.files].filter(
          (file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"),
        );
        if (dropped.length > 0) void readFiles(dropped);
      }}
    >
      {!rows ? (
        <section
          className={cn(
            "proto-card space-y-4 transition-colors",
            dragging && "ring-2 ring-brand",
          )}
        >
          <div className="flex items-start gap-3.5">
            <span className="bg-brand-soft text-brand flex size-11 shrink-0 items-center justify-center rounded-2xl">
              <FileSpreadsheet size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <h2 className="text-ink text-[17px] leading-[22px] font-semibold tracking-[-0.025em]">
                Import ABA PDF statements
              </h2>
              <p className="text-ink-muted text-sm leading-5">
                Pick one or more ABA Bank PDF statements (up to 4 MB each). Linked accounts update automatically; new accounts are reviewed first. Entries already in the app are skipped.
              </p>
            </div>
          </div>

          <div className="space-y-1">
            {fileInput("Update automatically", "primary", "full", "auto")}
            <div className="flex justify-center">
              {fileInput("Review statements first", "ghost", "sm")}
            </div>
          </div>

          {busy || autoBusy ? (
            <div className="space-y-2.5 pt-1" role="status" aria-live="polite">
              <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                <LoaderCircle className="size-4 animate-spin text-brand" aria-hidden="true" />
                <span>{autoBusy ? "Updating transactions from your statements..." : status}</span>
              </div>
              <div className="bg-track h-1.5 w-full overflow-hidden rounded-full">
                <div className="bg-brand h-full w-full origin-left rounded-full transition-transform duration-300 ease-out" style={{ transform: "scaleX(0.66)" }} />
              </div>
            </div>
          ) : null}

          {autoResult ? (
            <div className="border-hairline bg-surface-raised space-y-1.5 rounded-card border px-4 py-3.5" role="status">
              <p className="text-ink flex items-center gap-1.5 text-sm font-semibold">
                <CheckCircle2 size={16} className="text-inflow shrink-0" aria-hidden="true" />
                {autoResult.created > 0
                  ? `Added ${entryCount(autoResult.created)}`
                  : "Everything is already up to date"}
              </p>
              <p className="text-ink-muted text-xs leading-4">
                {`${autoResult.alreadyAdded} ${autoResult.alreadyAdded === 1 ? "entry was" : "entries were"} already in the app and skipped.`}
              </p>
              {autoResult.statements.map((statement) => (
                <p key={`${statement.accountNumber ?? ""}-${statement.fileName}`} className="text-ink-muted text-xs leading-4">
                  {`${statement.currency ?? ""} ${statement.accountNumber ? formatBankNumber(statement.accountNumber) : statement.fileName}: ${statement.added} new, ${statement.alreadyAdded} already added, ${statement.transactionCount} on the statement.`}
                </p>
              ))}
              {autoResult.adjustments.map((adjustment) => (
                <p key={`${adjustment.accountNumber}-${adjustment.date}`} className="text-ink-muted text-xs leading-4">
                  {`${formatBankNumber(adjustment.accountNumber)}: balance adjustment `}
                  <span className="text-inflow font-num tabular font-semibold">{formatMoney(adjustment.amount)}</span>
                  {` on ${formatShortDay(adjustment.date)}, so the balance matches the bank statement ending balance.`}
                </p>
              ))}
              {autoResult.skipped.map((problem) => (
                <p key={`${problem.fileName}-${problem.reason}`} className="text-warning flex items-start gap-2 text-xs font-medium leading-4" role="alert">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>{`${problem.fileName}: ${problem.reason}`}</span>
                </p>
              ))}
              {autoResult.created > 0 ? (
                <Link href="/transactions" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "mt-1")}>
                  View transactions
                </Link>
              ) : null}
            </div>
          ) : null}

          {problems.length > 0 ? (
            <div className="bg-warning-soft space-y-1.5 rounded-2xl px-3.5 py-3">
              {problems.map((problem) => (
                <p key={problem} className="text-warning flex items-start gap-2 text-xs font-medium leading-4" role="alert">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>{problem}</span>
                </p>
              ))}
            </div>
          ) : null}
        </section>
      ) : (
        <>
          <div className="space-y-3">
            {statements.map((statement, index) => {
              const eligibleAccounts = accounts.filter(
                (account) => account.isActive && account.currency === statement.currency,
              );
              const statementRows = rows.filter((row) => row.line.accountNumber === statement.accountNumber);
              const distinctAccountIds = new Set(statementRows.map((row) => row.accountId ?? ""));
              const assignedAccountId = distinctAccountIds.size === 1 ? [...distinctAccountIds][0] : "";
              const matchedAccount = statement.rememberedAccountId
                ? accountsById[statement.rememberedAccountId]
                : undefined;
              const existingOtherNumber =
                assignedAccountId && bankNumbers[assignedAccountId] && bankNumbers[assignedAccountId] !== statement.accountNumber
                  ? bankNumbers[assignedAccountId]
                  : null;
              const selectId = `stmt-acct-${index}-${statement.accountNumber}`;

              return (
                <section key={`stmt-${index}-${statement.accountNumber}`} className="proto-card space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-ink text-[15px] leading-5 font-semibold tracking-[-0.014em]">
                        {`${statement.bank} · ${formatBankNumber(statement.accountNumber)}`}
                      </p>
                      <p className="caption">
                        {statement.periodFrom && statement.periodTo
                          ? `${formatShortDay(statement.periodFrom)} to ${formatShortDay(statement.periodTo)}`
                          : statement.currency}
                        {` · ${entryCount(statement.transactionCount)}`}
                      </p>
                    </div>
                    {statement.reconciled ? (
                      <span className="bg-inflow-soft text-inflow inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        Balances match
                      </span>
                    ) : (
                      <span className="bg-warning-soft text-warning inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold">
                        <TriangleAlert size={13} aria-hidden="true" />
                        Check totals
                      </span>
                    )}
                  </div>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
                    {statement.openingBalance ? (
                      <div>
                        <dt className="text-ink-muted">Opening</dt>
                        <dd className="text-ink font-num tabular mt-0.5 font-semibold">
                          {formatMoney(statement.openingBalance)}
                        </dd>
                      </div>
                    ) : null}
                    <div>
                      <dt className="text-ink-muted">Money in</dt>
                      <dd className="text-inflow font-num tabular mt-0.5 font-semibold">
                        {formatMoney(statement.parsedMoneyIn)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Money out</dt>
                      <dd className="text-outflow font-num tabular mt-0.5 font-semibold">
                        {formatMoney(statement.parsedMoneyOut)}
                      </dd>
                    </div>
                    {statement.endingBalance ? (
                      <div>
                        <dt className="text-ink-muted">Ending</dt>
                        <dd className="text-ink font-num tabular mt-0.5 font-semibold">
                          {formatMoney(statement.endingBalance)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>

                  {statement.reconciliationNote ? (
                    <p className="text-warning flex items-start gap-1.5 text-xs font-medium" role="alert">
                      <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{statement.reconciliationNote}</span>
                    </p>
                  ) : null}

                  <div className="border-hairline border-t pt-3">
                    {matchedAccount ? (
                      <p className="text-ink-muted text-xs">
                        Matched to <span className="text-ink font-semibold">{matchedAccount.name}</span> by account number.
                      </p>
                    ) : eligibleAccounts.length > 0 ? (
                      <div className="space-y-1.5">
                        <label
                          htmlFor={selectId}
                          className="text-ink-muted block text-xs font-medium"
                        >
                          {`Link ${formatBankNumber(statement.accountNumber)} to account`}
                        </label>
                        <div className="import-select-wrap">
                          <select
                            id={selectId}
                            className={cn("import-select", !assignedAccountId && "is-attention")}
                            value={assignedAccountId}
                            onChange={(event) => assignAccountForStatement(statement.accountNumber, event.target.value)}
                          >
                            <option value="">Choose an account...</option>
                            {eligibleAccounts.map((account) => (
                              <option key={account.accountId} value={account.accountId}>
                                {account.name}
                              </option>
                            ))}
                          </select>
                          <ChevronDown size={15} className="import-select-chevron" aria-hidden="true" />
                        </div>
                        {statement.numberConflict === "closed" ? (
                          <p className="caption">
                            This account number is linked to a closed account and will not be reassigned automatically.
                          </p>
                        ) : statement.numberConflict === "other_currency" ? (
                          <p className="caption">
                            This account number is already linked to an account in another currency and will not be reassigned automatically.
                          </p>
                        ) : existingOtherNumber ? (
                          <p className="caption">
                            {`That account already remembers ${formatBankNumber(existingOtherNumber)}, so saving will not overwrite it.`}
                          </p>
                        ) : (
                          <p className="caption">
                            This account number will be remembered when you save.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-warning text-xs font-medium">
                        {`Add a ${statement.currency} account first to import this statement.`}
                      </p>
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          <section className="proto-card space-y-3 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-ink text-[15px] leading-5 font-semibold tracking-[-0.014em]">
                  {`Review ${entryCount(rows.length)}`}
                </p>
                <p className="caption">
                  {`${ticked.length} selected`}
                  {duplicateCount > 0 ? ` · ${duplicateCount} already added` : null}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {duplicateCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setHideDuplicates((hide) => !hide)}
                    className="text-ink-muted hover:text-ink min-h-11 rounded-full px-3 text-xs font-semibold active:opacity-60"
                  >
                    {hideDuplicates ? "Show already added" : "Hide already added"}
                  </button>
                ) : null}
                {selectableVisible.length > 0 ? (
                  <button
                    type="button"
                    onClick={toggleAllSelectable}
                    className="text-brand min-h-11 rounded-full px-3 text-xs font-semibold active:opacity-60"
                  >
                    {allVisibleSelected ? "Deselect all" : "Select all"}
                  </button>
                ) : null}
                {fileInput("Read other PDFs", "secondary", "sm")}
              </div>
            </div>

            {problems.length > 0 ? (
              <div className="bg-warning-soft space-y-1.5 rounded-2xl px-3.5 py-2.5">
                {problems.map((problem) => (
                  <p key={problem} className="text-warning flex items-start gap-2 text-xs font-medium leading-4" role="alert">
                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{problem}</span>
                  </p>
                ))}
              </div>
            ) : null}
          </section>
        </>
      )}

      {rows ? (
        groupedSections.length === 0 ? (
          <div className="proto-card py-8 text-center">
            <p className="text-ink text-sm font-semibold">Everything on this statement is already added</p>
            <p className="caption mt-1">Show already added rows above if you need to inspect or re-import one.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {groupedSections.map((section) => (
              <section key={section.date} aria-label={section.label} className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-ink-muted truncate text-[13px] leading-[18px] font-semibold tracking-[-0.006em]">
                    {section.label}
                  </h2>
                </div>

                <ul className="group-card divide-hairline divide-y">
                  {section.rows.map((row) => (
                    <StatementReviewRow
                      key={row.draft.key}
                      row={row}
                      accounts={accounts.filter((account) => account.isActive && account.currency === row.line.currency)}
                      categories={categories.filter((category) => category.appliesTo.includes(row.draft.type))}
                      selectedCategory={row.categoryId ? categoriesById[row.categoryId] : undefined}
                      onChange={(change) => updateRow(row.draft.key, change)}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )
      ) : null}

      {rows ? (
        <div className="import-dock">
          <div className="mx-auto max-w-[640px] space-y-2 lg:max-w-[1120px]">
            {saveError ? (
              <p className="text-outflow flex items-center gap-1.5 text-xs font-medium" role="alert">
                <TriangleAlert size={14} aria-hidden="true" />
                {saveError}
              </p>
            ) : (
              <div className="flex items-center justify-between gap-2 px-1 text-xs">
                <span className="text-ink-muted font-medium">
                  {ticked.length === 0 ? "Select entries to import" : `${entryCount(ticked.length)} selected`}
                </span>
                {tooManySelected ? (
                  <span className="text-warning font-medium">
                    {`Select at most ${MAX_SAVE_ENTRIES} entries per save`}
                  </span>
                ) : missingAccountCount > 0 ? (
                  <span className="text-warning font-medium">Choose an account</span>
                ) : missingCategoryCount > 0 ? (
                  <span className="text-ink-muted font-medium">
                    {`${missingCategoryCount} without a category ${missingCategoryCount === 1 ? "goes" : "go"} to Other`}
                  </span>
                ) : ticked.length > 0 ? (
                  <span className="text-inflow font-medium">Ready to save</span>
                ) : null}
              </div>
            )}
            <Button size="full" onClick={save} loading={saving} disabled={saving || ticked.length === 0 || incomplete}>
              {`Add ${entryCount(ticked.length)}`}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatementReviewRow({
  row,
  accounts,
  categories,
  selectedCategory,
  onChange,
}: {
  row: StatementRow;
  accounts: AccountBalance[];
  categories: Category[];
  selectedCategory?: Category;
  onChange: (change: Partial<StatementRow>) => void;
}) {
  const noteId = useId();
  const { draft, line, problem } = row;
  const name = line.counterparty;
  const displayTitle = line.direction === "paid" ? name : `From ${name}`;
  const guessed = !row.categoryTouched && draft.categorySource === "keyword";
  const shown = draft.amount ? formatMoney(signedAmount(draft.type, draft.amount)) : line.amount;
  const timeText = row.occurredAt ? SHORT_TIME.format(new Date(row.occurredAt)) : line.time;
  const needsAccount = row.include && !row.accountId;
  const needsCategory = row.include && !row.categoryId;
  const tileColor = selectedCategory ? categoryColorToken(selectedCategory) : "var(--color-ink-faint)";
  const hasNote = Boolean(problem || row.duplicate || needsAccount || needsCategory);

  return (
    <li className={cn("px-4 py-3.5 transition-opacity duration-150", !row.include && !problem && "opacity-60")}>
      <div className="flex items-start gap-2.5">
        <label className="import-check">
          <input
            type="checkbox"
            className="sr-only"
            aria-label={`Include ${name} (${shown} at ${line.time})`}
            aria-describedby={hasNote ? noteId : undefined}
            checked={row.include}
            disabled={problem !== null}
            onChange={(event) => onChange({ include: event.target.checked })}
          />
          <span className="import-check-circle" aria-hidden="true">
            {row.include ? <Check size={14} /> : null}
          </span>
        </label>

        <RowIconTile color={tileColor} className="mt-0.5 hidden sm:inline-flex">
          <CategoryIcon category={selectedCategory} size={16} />
        </RowIconTile>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-ink truncate text-[15px] leading-5 font-semibold tracking-[-0.014em]">
              {displayTitle}
            </p>
            <p
              className={cn(
                "font-num tabular shrink-0 text-[15px] leading-5 font-semibold",
                draft.type === "expense" ? "text-outflow" : "text-inflow",
              )}
            >
              {shown}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="text-ink-muted">{`${formatShortDay(line.date)} · ${timeText}`}</span>
            {line.reference ? (
              <span className="text-ink-faint font-num">{`REF# ${line.reference}`}</span>
            ) : null}
            {row.duplicate ? (
              <span
                id={!problem && !needsAccount && !needsCategory ? noteId : undefined}
                className="bg-warning-soft text-warning rounded-full px-2 py-0.5 text-[11px] font-medium"
              >
                Already added
              </span>
            ) : null}
          </div>

          {problem ? (
            <p id={noteId} className="text-warning flex items-center gap-1.5 text-xs font-medium">
              <TriangleAlert size={13} className="shrink-0" aria-hidden="true" />
              <span>{problem}</span>
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="min-w-0">
                <div className="import-select-wrap">
                  <select
                    aria-label={`Account for ${name}`}
                    className={cn("import-select", needsAccount && "is-attention")}
                    value={row.accountId ?? ""}
                    onChange={(event) => onChange({ accountId: event.target.value || null, accountTouched: true })}
                  >
                    {!row.accountId ? <option value="">Choose an account...</option> : null}
                    {accounts.map((account) => (
                      <option key={account.accountId} value={account.accountId}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} className="import-select-chevron" aria-hidden="true" />
                </div>
                {needsAccount ? (
                  <p id={noteId} className="text-warning mt-1 px-1 text-[11px] font-medium">
                    Choose an account
                  </p>
                ) : !draft.accountKnown && !row.accountTouched ? (
                  <p className="text-ink-muted mt-1 px-1 text-[11px]">{`Account ${formatBankNumber(line.accountNumber)}`}</p>
                ) : null}
              </div>

              <div className="min-w-0">
                <div className="import-select-wrap">
                  <select
                    aria-label={`Category for ${name}`}
                    className="import-select"
                    value={row.categoryId ?? ""}
                    onChange={(event) => onChange({ categoryId: event.target.value || null, categoryTouched: true })}
                  >
                    <option value="">No category</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {categoryLabel(category)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} className="import-select-chevron" aria-hidden="true" />
                </div>
                {guessed ? (
                  <p className="text-ink-muted mt-1 px-1 text-[11px]">(guess)</p>
                ) : null}
                {needsCategory ? (
                  <p id={!needsAccount ? noteId : undefined} className="text-ink-muted mt-1 px-1 text-[11px]">
                    Saved as Other unless you pick one
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

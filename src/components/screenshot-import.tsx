"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";

import {
  extractAndPrepareScreenshot,
  extractScreenshot,
  prepareImport,
  saveImport,
} from "@/app/actions/screenshot-import";
import { CalendarDays, ChevronDown, Sparkles } from "@/components/app-icon";
import { LoaderCircle, TriangleAlert } from "@/components/app-icon-shell";
import { Check } from "@/components/app-icon-ui";
import { CategoryIcon, categoryColorToken, RowIconTile } from "@/components/category-icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { withActionFeedback } from "@/lib/action-feedback";
import { calendarDate, calendarDateTimeToInstant, isCalendarDate, shiftCalendarDate } from "@/lib/calendar";
import { categoryLabel } from "@/lib/domain/categories";
import type { ExtractedLine, ImportDraft } from "@/lib/domain/screenshot-import";
import { signedAmount } from "@/lib/domain/transactions";
import type { AccountBalance, Category } from "@/lib/domain/types";
import { readScreenshotCaptureDate, shrinkImage } from "@/lib/image-shrink";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const BANK_TIMEZONE = "Asia/Phnom_Penh";
const FUTURE_GRACE_MS = 5 * 60_000;
const FUTURE_PROBLEM = "That date is in the future.";
const INVALID_DATE_PROBLEM = "The date or time on this line could not be read.";
const MAX_CONCURRENT_READS = 2;

interface Row {
  draft: ImportDraft;
  line: ExtractedLine;
  occurredAt: string;
  problem: string | null;
  include: boolean;
  accountId: string | null;
  categoryId: string | null;
  accountTouched: boolean;
  categoryTouched: boolean;
  dateEdited: boolean;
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

function isDateProblem(problem: string | null): boolean {
  return problem === FUTURE_PROBLEM || problem === INVALID_DATE_PROBLEM;
}

function withUpdatedDate(row: Row, nextDate: string): Row {
  if (!isCalendarDate(nextDate)) return row;
  const nextLine: ExtractedLine = { ...row.line, date: nextDate, dateInferred: false };
  let occurredAt = "";
  let dateProblem: string | null = null;
  try {
    const instant = calendarDateTimeToInstant(`${nextDate}T${row.line.time}`, BANK_TIMEZONE);
    occurredAt = instant.toISOString();
    if (instant.getTime() > Date.now() + FUTURE_GRACE_MS) dateProblem = FUTURE_PROBLEM;
  } catch {
    dateProblem = INVALID_DATE_PROBLEM;
  }

  let nextProblem = dateProblem;
  if (!nextProblem && !row.draft.amount) nextProblem = `Could not read the amount "${row.line.amount}".`;
  if (!nextProblem && !row.accountId) nextProblem = `Add a ${row.line.currency} account first.`;

  const clearedDateBlock = isDateProblem(row.problem) && nextProblem === null;
  return {
    ...row,
    line: nextLine,
    occurredAt,
    problem: nextProblem,
    include: nextProblem ? false : clearedDateBlock ? !row.draft.duplicate : row.include,
    dateEdited: true,
  };
}

function toRows(drafts: readonly ImportDraft[]): Row[] {
  return drafts.map((draft) => ({
    draft,
    line: draft.line,
    occurredAt: draft.occurredAt,
    problem: draft.problem,
    include: draft.include,
    accountId: draft.accountId,
    categoryId: draft.categoryId,
    accountTouched: false,
    categoryTouched: false,
    dateEdited: false,
  }));
}

/**
 * Add entries from screenshots of a bank's transaction list.
 *
 * Read, review, then one tap to save. Nothing reaches the ledger before that tap:
 * a misread amount that saved itself would be worse than the typing it replaced.
 */
export function ScreenshotImport({ accounts, categories }: { accounts: AccountBalance[]; categories: Category[] }) {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const expenseCategoryNames = useMemo(
    () => categories.filter((category) => category.appliesTo.includes("expense")).map((category) => category.name),
    [categories],
  );
  const incomeCategoryNames = useMemo(
    () =>
      categories
        .filter((category) => category.appliesTo.some((type) => type === "income" || type === "refund"))
        .map((category) => category.name),
    [categories],
  );
  const categoriesById = useMemo(
    () => Object.fromEntries(categories.map((category) => [category.id, category])),
    [categories],
  );

  function buildForm(blob: Blob, capturedDate: string | null): FormData {
    const form = new FormData();
    form.set("image", blob, "screenshot.jpg");
    if (capturedDate) form.set("capturedDate", capturedDate);
    form.set("expenseCategories", JSON.stringify(expenseCategoryNames));
    form.set("incomeCategories", JSON.stringify(incomeCategoryNames));
    return form;
  }

  async function read(files: File[]) {
    if (files.length === 0) return;
    setProblems([]);
    setSaveError(null);
    setRows(null);
    setProgress({ done: 0, total: files.length });
    setStatus(files.length === 1 ? "Preparing screenshot..." : `Preparing ${files.length} screenshots...`);

    // Shrink and inspect capture dates in parallel before uploading.
    const preparedFiles = await Promise.all(
      files.map(async (file, index) => {
        try {
          const [blob, capturedDate] = await Promise.all([
            shrinkImage(file),
            readScreenshotCaptureDate(file, BANK_TIMEZONE),
          ]);
          return { index, ok: true as const, blob, capturedDate };
        } catch (error) {
          return {
            index,
            ok: false as const,
            error: `Screenshot ${index + 1}: ${error instanceof Error ? error.message : "Could not prepare that image."}`,
          };
        }
      }),
    );

    const failures: string[] = [];
    const ready = preparedFiles.filter((item): item is Extract<typeof item, { ok: true }> => {
      if (!item.ok) failures.push(item.error);
      return item.ok;
    });

    if (ready.length === 0) {
      setStatus(null);
      setProgress(null);
      setProblems(failures.length ? failures : ["No transactions found on those screenshots."]);
      return;
    }

    // Single screenshot fast path: extract and prepare in one server round trip.
    if (ready.length === 1 && failures.length === 0) {
      setStatus("Reading and matching your history...");
      const form = buildForm(ready[0].blob, ready[0].capturedDate);
      const result = await withActionFeedback(
        () => extractAndPrepareScreenshot(form),
        "Could not read this screenshot.",
      );
      setStatus(null);
      setProgress(null);
      if (!result.ok) {
        setProblems([`Screenshot ${ready[0].index + 1}: ${result.error}`]);
        return;
      }
      if (result.data.drafts.length === 0) {
        setProblems(["No transactions found on that screenshot."]);
        return;
      }
      setRows(toRows(result.data.drafts));
      return;
    }

    // Multi-screenshot path: bounded concurrency keeps wall-clock time low while respecting rate limits.
    const extractedSlots: Array<ExtractedLine[] | null> = new Array(ready.length).fill(null);
    let completed = 0;
    let cursor = 0;
    setStatus(`Reading ${ready.length} screenshots...`);

    const worker = async () => {
      while (cursor < ready.length) {
        const slot = cursor;
        cursor += 1;
        const item = ready[slot];
        const form = buildForm(item.blob, item.capturedDate);
        const result = await withActionFeedback(
          () => extractScreenshot(form),
          "Could not read this screenshot.",
        );
        if (result.ok) extractedSlots[slot] = result.data.lines;
        else failures.push(`Screenshot ${item.index + 1}: ${result.error}`);
        completed += 1;
        setProgress({ done: completed, total: ready.length });
        if (completed < ready.length) {
          setStatus(`Read ${completed} of ${ready.length} screenshots...`);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(MAX_CONCURRENT_READS, ready.length) }, () => worker()),
    );

    const lines = extractedSlots.flatMap((slot) => slot ?? []);
    if (lines.length === 0) {
      setStatus(null);
      setProgress(null);
      setProblems(failures.length ? failures : ["No transactions found on those screenshots."]);
      return;
    }

    setStatus("Matching accounts and categories...");
    const prepared = await withActionFeedback(
      () => prepareImport(lines),
      "Could not prepare the entries. Try again.",
    );
    setStatus(null);
    setProgress(null);
    setProblems(prepared.ok ? failures : [...failures, prepared.error]);
    if (!prepared.ok) return;

    setRows(toRows(prepared.data.drafts));
  }

  function update(key: string, change: Partial<Row>) {
    setRows((current) => current?.map((row) => (row.draft.key === key ? { ...row, ...change } : row)) ?? null);
  }

  function updateRowDate(key: string, nextDate: string) {
    setRows((current) => current?.map((row) => (row.draft.key === key ? withUpdatedDate(row, nextDate) : row)) ?? null);
  }

  function shiftGroupDate(isoDate: string, deltaDays: number) {
    if (!isCalendarDate(isoDate)) return;
    const nextDate = shiftCalendarDate(isoDate, deltaDays);
    setRows((current) =>
      current?.map((row) => (row.line.date === isoDate ? withUpdatedDate(row, nextDate) : row)) ?? null,
    );
  }

  function toggleAllSelectable() {
    if (!rows) return;
    const selectable = rows.filter((row) => row.problem === null);
    const allSelected = selectable.length > 0 && selectable.every((row) => row.include);
    setRows(
      rows.map((row) => (row.problem === null ? { ...row, include: !allSelected } : row)),
    );
  }

  const ticked = rows?.filter((row) => row.include) ?? [];
  const missingCategoryCount = ticked.filter((row) => !row.categoryId).length;
  const missingAccountCount = ticked.filter((row) => !row.accountId).length;
  const incomplete = missingCategoryCount > 0 || missingAccountCount > 0;
  const selectableCount = rows?.filter((row) => row.problem === null).length ?? 0;
  const allSelected = selectableCount > 0 && ticked.length === selectableCount;

  const groupedSections = useMemo(() => {
    if (!rows) return [];
    const byDate = new Map<string, Row[]>();
    for (const row of rows) {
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
        hasInferred: sectionRows.some((row) => row.line.dateInferred && !row.dateEdited),
        hasDateProblem: sectionRows.some((row) => isDateProblem(row.problem)),
        rows: sectionRows,
      }));
  }, [rows]);

  const todayIso = calendarDate(new Date(), BANK_TIMEZONE);
  const yesterdayIso = shiftCalendarDate(todayIso, -1);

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
            categoryId: row.categoryId,
            line: row.line,
          })),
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

  const fileInput = (labelText: string, variant: "primary" | "secondary", size: "full" | "sm") => (
    <label
      className={cn(
        buttonVariants({ variant, size }),
        "cursor-pointer select-none focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2 focus-within:ring-offset-surface",
      )}
    >
      {labelText}
      <input
        type="file"
        accept="image/*"
        multiple
        aria-label="Choose screenshots"
        className="sr-only"
        disabled={status !== null || saving}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void read(files);
        }}
      />
    </label>
  );

  const busy = status !== null;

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
        const dropped = [...event.dataTransfer.files].filter((file) => file.type.startsWith("image/"));
        if (dropped.length > 0) void read(dropped);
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
              <Sparkles size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <h2 className="text-ink text-[17px] leading-[22px] font-semibold tracking-[-0.025em]">
                Import ABA screenshots
              </h2>
              <p className="text-ink-muted text-sm leading-5">
                Pick one or more screenshots of your bank&apos;s transaction list. Nothing is saved until you review it.
              </p>
            </div>
          </div>

          {fileInput("Choose screenshots", "primary", "full")}

          {busy ? (
            <div className="space-y-2.5 pt-1" role="status" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-muted">
                <span className="flex items-center gap-2">
                  <LoaderCircle className="size-4 animate-spin text-brand" aria-hidden="true" />
                  {status}
                </span>
                {progress && progress.total > 1 ? (
                  <span className="font-num tabular">{progress.done}/{progress.total}</span>
                ) : null}
              </div>
              <div className="bg-track h-1.5 w-full overflow-hidden rounded-full">
                <div
                  className="bg-brand h-full w-full origin-left rounded-full transition-transform duration-300 ease-out"
                  style={{
                    transform: `scaleX(${
                      progress && progress.total > 1
                        ? Math.max(1 / 5, Math.min(1, progress.done / progress.total))
                        : 2 / 3
                    })`,
                  }}
                />
              </div>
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
        <section className="proto-card space-y-3 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-ink text-[15px] leading-5 font-semibold tracking-[-0.014em]">
                {`Review ${entryCount(rows.length)}`}
              </p>
              <p className="caption">
                {`${ticked.length} selected`}
                {rows.length - selectableCount > 0
                  ? ` · ${rows.length - selectableCount} need attention`
                  : null}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {selectableCount > 0 ? (
                <button
                  type="button"
                  onClick={toggleAllSelectable}
                  className="text-brand min-h-11 rounded-full px-3 text-xs font-semibold active:opacity-60"
                >
                  {allSelected ? "Deselect all" : "Select all"}
                </button>
              ) : null}
              {fileInput("Read other screenshots", "secondary", "sm")}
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
      )}

      {busy ? <LoadingReviewSkeleton /> : null}

      {rows ? (
        <div className="space-y-5">
          {groupedSections.map((section) => (
            <section key={section.date} aria-label={section.label} className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="text-ink-muted truncate text-[13px] leading-[18px] font-semibold tracking-[-0.006em]">
                    {section.label}
                  </h2>
                  {section.hasInferred ? (
                    <span className="bg-brand-soft text-brand rounded-full px-2 py-0.5 text-[11px] font-medium">
                      Adjusted
                    </span>
                  ) : null}
                </div>
                {isCalendarDate(section.date) && (section.hasDateProblem || section.hasInferred || section.date === todayIso) ? (
                  <button
                    type="button"
                    onClick={() => shiftGroupDate(section.date, -1)}
                    className={cn(
                      "import-pill-btn shrink-0",
                      section.hasDateProblem && "is-warning",
                    )}
                  >
                    <CalendarDays size={13} aria-hidden="true" />
                    {`Move to ${formatShortDay(shiftCalendarDate(section.date, -1))}`}
                  </button>
                ) : null}
              </div>

              <ul className="group-card divide-hairline divide-y">
                {section.rows.map((row) => (
                  <ReviewRow
                    key={row.draft.key}
                    row={row}
                    accounts={accounts.filter((account) => account.isActive && account.currency === row.line.currency)}
                    categories={categories.filter((category) => category.appliesTo.includes(row.draft.type))}
                    selectedCategory={row.categoryId ? categoriesById[row.categoryId] : undefined}
                    todayIso={todayIso}
                    yesterdayIso={yesterdayIso}
                    onChange={(change) => update(row.draft.key, change)}
                    onDateChange={(nextDate) => updateRowDate(row.draft.key, nextDate)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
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
                {missingCategoryCount > 0 ? (
                  <span className="text-warning font-medium">
                    {`${missingCategoryCount} ${missingCategoryCount === 1 ? "needs" : "need"} a category`}
                  </span>
                ) : missingAccountCount > 0 ? (
                  <span className="text-warning font-medium">Choose an account</span>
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

function LoadingReviewSkeleton() {
  return (
    <div className="group-card divide-hairline divide-y" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="flex items-start gap-3 px-4 py-3.5">
          <div className="skeleton mt-0.5 size-6 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2.5">
            <div className="flex items-baseline justify-between gap-4">
              <div className="skeleton h-4 w-40 rounded" />
              <div className="skeleton h-4 w-16 rounded" />
            </div>
            <div className="skeleton h-3 w-24 rounded" />
            <div className="grid grid-cols-2 gap-2">
              <div className="skeleton h-10 rounded-xl" />
              <div className="skeleton h-10 rounded-xl" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ReviewRow({
  row,
  accounts,
  categories,
  selectedCategory,
  todayIso,
  yesterdayIso,
  onChange,
  onDateChange,
}: {
  row: Row;
  accounts: AccountBalance[];
  categories: Category[];
  selectedCategory?: Category;
  todayIso: string;
  yesterdayIso: string;
  onChange: (change: Partial<Row>) => void;
  onDateChange: (nextDate: string) => void;
}) {
  const noteId = useId();
  const [editingDate, setEditingDate] = useState(false);
  const { draft, line, problem } = row;
  const name = line.counterparty;
  const displayTitle = line.direction === "paid" ? name : `From ${name}`;
  const guessed = !row.categoryTouched && (draft.categorySource === "ai" || draft.categorySource === "keyword");
  const shown = draft.amount ? formatMoney(signedAmount(draft.type, draft.amount)) : line.amount;
  const timeText = row.occurredAt ? SHORT_TIME.format(new Date(row.occurredAt)) : line.time;
  const canEditDate = isDateProblem(problem) || problem === null;
  const needsCategory = row.include && !row.categoryId;
  const showDateEditor = editingDate || isDateProblem(problem);
  const tileColor = selectedCategory ? categoryColorToken(selectedCategory) : "var(--color-ink-faint)";
  const hasNote = Boolean(problem || draft.duplicate || needsCategory);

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
            {canEditDate ? (
              <button
                type="button"
                onClick={() => setEditingDate((open) => !open)}
                className="text-ink-muted hover:text-ink inline-flex items-center gap-1 rounded-md py-0.5 transition-colors"
                aria-expanded={showDateEditor}
                aria-label={`Change date for ${name}`}
              >
                <span>{`${formatShortDay(line.date)} · ${timeText}`}</span>
                <CalendarDays size={12} className="opacity-70" aria-hidden="true" />
              </button>
            ) : (
              <span className="text-ink-muted">{`${line.date} · ${line.time}`}</span>
            )}

            {line.reference ? (
              <span className="text-ink-faint font-num">{`REF# ${line.reference}`}</span>
            ) : null}

            {draft.duplicate ? (
              <span
                id={!problem && !needsCategory ? noteId : undefined}
                className="bg-warning-soft text-warning rounded-full px-2 py-0.5 text-[11px] font-medium"
              >
                Already added
              </span>
            ) : null}

            {line.dateInferred && !row.dateEdited ? (
              <span className="text-brand text-[11px] font-medium">
                Date adjusted
              </span>
            ) : null}
          </div>

          {showDateEditor && canEditDate ? (
            <div className="bg-surface-container-low flex flex-wrap items-center gap-2 rounded-xl p-2">
              {line.date !== yesterdayIso ? (
                <button
                  type="button"
                  onClick={() => {
                    onDateChange(yesterdayIso);
                    setEditingDate(false);
                  }}
                  className="import-pill-btn"
                >
                  {`Use ${formatShortDay(yesterdayIso)}`}
                </button>
              ) : null}
              <input
                type="date"
                aria-label={`Date for ${name}`}
                max={todayIso}
                value={isCalendarDate(line.date) ? line.date : yesterdayIso}
                onChange={(event) => {
                  if (event.target.value) {
                    onDateChange(event.target.value);
                    setEditingDate(false);
                  }
                }}
                className="bg-surface text-ink border-hairline rounded-lg border px-2.5 py-1 text-base font-medium"
              />
            </div>
          ) : null}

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
                    className="import-select"
                    value={row.accountId ?? ""}
                    onChange={(event) => onChange({ accountId: event.target.value || null, accountTouched: true })}
                  >
                    {accounts.map((account) => (
                      <option key={account.accountId} value={account.accountId}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} className="import-select-chevron" aria-hidden="true" />
                </div>
                {!draft.accountKnown && !row.accountTouched ? (
                  <p className="text-ink-muted mt-1 px-1 text-[11px]">{`Check account ..${line.accountNumber.slice(-3)}`}</p>
                ) : null}
              </div>

              <div className="min-w-0">
                <div className="import-select-wrap">
                  <select
                    aria-label={`Category for ${name}`}
                    className={cn("import-select", needsCategory && "is-attention")}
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
                  <p id={noteId} className="text-warning mt-1 px-1 text-[11px] font-medium">
                    Pick a category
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

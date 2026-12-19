"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { extractScreenshot, prepareImport, saveImport } from "@/app/actions/screenshot-import";
import { LoaderCircle, TriangleAlert } from "@/components/app-icon-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { withActionFeedback } from "@/lib/action-feedback";
import { categoryLabel } from "@/lib/domain/categories";
import type { ExtractedLine, ImportDraft } from "@/lib/domain/screenshot-import";
import { signedAmount } from "@/lib/domain/transactions";
import type { AccountBalance, Category } from "@/lib/domain/types";
import { formatMoney } from "@/lib/money";
import { shrinkImage } from "@/lib/image-shrink";
import { cn } from "@/lib/utils";

interface Row {
  draft: ImportDraft;
  include: boolean;
  accountId: string | null;
  categoryId: string | null;
  accountTouched: boolean;
  categoryTouched: boolean;
}

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Phnom_Penh",
});

function entryCount(count: number): string {
  return `${count} ${count === 1 ? "entry" : "entries"}`;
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
  const [problems, setProblems] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function read(files: File[]) {
    if (files.length === 0) return;
    setProblems([]);
    setSaveError(null);
    setRows(null);

    const lines: ExtractedLine[] = [];
    const failures: string[] = [];
    for (const [index, file] of files.entries()) {
      setStatus(`Reading screenshot ${index + 1} of ${files.length}...`);
      try {
        const form = new FormData();
        form.set("image", await shrinkImage(file), "screenshot.jpg");
        const result = await withActionFeedback(() => extractScreenshot(form), "Could not read this screenshot.");
        if (result.ok) lines.push(...result.data.lines);
        else failures.push(`Screenshot ${index + 1}: ${result.error}`);
      } catch (error) {
        failures.push(`Screenshot ${index + 1}: ${error instanceof Error ? error.message : "Could not prepare that image."}`);
      }
    }

    if (lines.length === 0) {
      setStatus(null);
      setProblems(failures.length ? failures : ["No transactions found on those screenshots."]);
      return;
    }

    setStatus("Matching accounts and categories...");
    const prepared = await withActionFeedback(() => prepareImport(lines), "Could not prepare the entries. Try again.");
    setStatus(null);
    setProblems(prepared.ok ? failures : [...failures, prepared.error]);
    if (!prepared.ok) return;

    setRows(prepared.data.drafts.map((draft) => ({
      draft,
      include: draft.include,
      accountId: draft.accountId,
      categoryId: draft.categoryId,
      accountTouched: false,
      categoryTouched: false,
    })));
  }

  function update(key: string, change: Partial<Row>) {
    setRows((current) => current?.map((row) => (row.draft.key === key ? { ...row, ...change } : row)) ?? null);
  }

  const ticked = rows?.filter((row) => row.include) ?? [];
  const incomplete = ticked.some((row) => !row.categoryId || !row.accountId);

  async function save() {
    if (saving || ticked.length === 0 || incomplete) return;
    setSaving(true);
    setSaveError(null);
    const result = await withActionFeedback(
      () => saveImport(ticked.map((row) => ({ key: row.draft.key, accountId: row.accountId!, categoryId: row.categoryId, line: row.draft.line }))),
      "Could not confirm the save. Check Activity before trying again.",
    );
    setSaving(false);
    if (!result.ok) {
      setSaveError(result.error);
      return;
    }
    router.push("/transactions");
  }

  return (
    <div className="space-y-4 pb-24">
      <Card>
        <CardBody className="space-y-3">
          <p className="text-ink-muted text-sm">
            Screenshots of your bank&apos;s transaction list. Nothing is saved until you review it.
          </p>
          <label className={cn(buttonVariants({ variant: rows ? "secondary" : "primary", size: "full" }), "cursor-pointer")}>
            {rows ? "Read other screenshots" : "Choose screenshots"}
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
          {status ? (
            <p className="text-ink-muted flex items-center gap-2 text-sm" role="status">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              {status}
            </p>
          ) : null}
          {problems.map((problem) => (
            <p key={problem} className="text-warning flex items-start gap-2 text-sm" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {problem}
            </p>
          ))}
        </CardBody>
      </Card>

      {rows ? (
        <ul className="space-y-2">
          {rows.map((row) => (
            <ReviewRow
              key={row.draft.key}
              row={row}
              accounts={accounts.filter((account) => account.isActive && account.currency === row.draft.line.currency)}
              categories={categories.filter((category) => category.appliesTo.includes(row.draft.type))}
              onChange={(change) => update(row.draft.key, change)}
            />
          ))}
        </ul>
      ) : null}

      {rows ? (
        <div className="bg-surface/95 sticky bottom-4 space-y-2 rounded-2xl p-2">
          {saveError ? <p className="text-outflow px-2 text-sm" role="alert">{saveError}</p> : null}
          <Button size="full" onClick={save} disabled={saving || ticked.length === 0 || incomplete}>
            {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
            {`Add ${entryCount(ticked.length)}`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ReviewRow({ row, accounts, categories, onChange }: {
  row: Row;
  accounts: AccountBalance[];
  categories: Category[];
  onChange: (change: Partial<Row>) => void;
}) {
  const { draft } = row;
  const name = draft.line.counterparty;
  const guessed = !row.categoryTouched && (draft.categorySource === "ai" || draft.categorySource === "keyword");
  const shown = draft.amount ? formatMoney(signedAmount(draft.type, draft.amount)) : draft.line.amount;

  return (
    <li className={cn("bg-surface border-border-subtle rounded-2xl border p-3", !row.include && "opacity-70")}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-5 shrink-0"
          aria-label={`Include ${name}`}
          checked={row.include}
          disabled={draft.problem !== null}
          onChange={(event) => onChange({ include: event.target.checked })}
        />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-ink truncate text-sm font-semibold">{draft.notes}</p>
            <p className={cn("tabular shrink-0 text-sm font-semibold", draft.type === "expense" ? "text-outflow" : "text-inflow")}>{shown}</p>
          </div>
          <p className="text-ink-muted text-xs">
            {draft.occurredAt ? WHEN.format(new Date(draft.occurredAt)) : `${draft.line.date} ${draft.line.time}`}
            {draft.duplicate ? <span className="text-warning ml-2 font-medium">Already added</span> : null}
          </p>
          {draft.problem ? (
            <p className="text-warning text-xs font-medium">{draft.problem}</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0">
                <select
                  aria-label={`Account for ${name}`}
                  className="filter-chip w-full pr-3"
                  value={row.accountId ?? ""}
                  onChange={(event) => onChange({ accountId: event.target.value || null, accountTouched: true })}
                >
                  {accounts.map((account) => (
                    <option key={account.accountId} value={account.accountId}>{account.name}</option>
                  ))}
                </select>
                {!draft.accountKnown && !row.accountTouched ? (
                  <p className="text-ink-muted mt-1 text-xs">{`Check account ..${draft.line.accountNumber.slice(-3)}`}</p>
                ) : null}
              </div>
              <div className="min-w-0">
                <select
                  aria-label={`Category for ${name}`}
                  className="filter-chip w-full pr-3"
                  value={row.categoryId ?? ""}
                  onChange={(event) => onChange({ categoryId: event.target.value || null, categoryTouched: true })}
                >
                  <option value="">No category</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>{categoryLabel(category)}</option>
                  ))}
                </select>
                {guessed ? <p className="text-ink-muted mt-1 text-xs">(guess)</p> : null}
                {row.include && !row.categoryId ? <p className="text-warning mt-1 text-xs font-medium">Pick a category</p> : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

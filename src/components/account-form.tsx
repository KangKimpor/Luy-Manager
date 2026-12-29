"use client";

import { TriangleAlert } from "@/components/app-icon-shell";
import { Check } from "@/components/app-icon-ui";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { CurrencyBadge } from "@/components/money-amount";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { createAccount, updateAccount } from "@/app/actions/accounts";
import { ACCOUNT_PRESETS, ACCOUNT_TYPE_LABELS, formatBankNumber } from "@/lib/domain/accounts";
import { ACCOUNT_TYPES, type Account, type AccountType } from "@/lib/domain/types";
import { CURRENCIES, decimalAmount, money, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { withActionFeedback } from "@/lib/action-feedback";

/**
 * Create or edit one account (PRD Section 6).
 *
 * Starts from the presets in the domain layer (ABA, ACLEDA, Wing, TrueMoney, cash
 * in each currency) because typing an institution name and picking a colour by
 * hand is the most tedious part of setting up a finance app, and these are the
 * institutions a Cambodian user actually holds money with.
 *
 * Currency is fixed once the account exists. Every transaction on it is denominated
 * in that currency, so changing it would reinterpret every stored amount:
 * 1,240,000 riel silently becoming $12,400. Banks model this the same way: separate
 * USD and KHR accounts rather than one that switches.
 */

export function AccountForm({ account }: { account?: Account }) {
  const router = useRouter();
  const editing = account !== undefined;

  const [name, setName] = useState(account?.name ?? "");
  const [institution, setInstitution] = useState(account?.institution ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? "bank");
  const [currency, setCurrency] = useState<CurrencyCode>(account?.currency ?? "USD");
  const [openingBalance, setOpeningBalance] = useState(
    account ? formatMinorForInput(account.openingBalance, account.currency) : "",
  );
  const [bankNumber, setBankNumber] = useState(
    account?.bankNumber ? formatBankNumber(account.bankNumber) : "",
  );
  const [includeInNetWorth, setIncludeInNetWorth] = useState(
    account?.includeInNetWorth ?? true,
  );
  const [icon, setIcon] = useState(account?.icon ?? "");
  const [color, setColor] = useState(account?.color ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyPreset(preset: (typeof ACCOUNT_PRESETS)[number]) {
    setName(preset.label);
    setInstitution(preset.institution ?? "");
    setType(preset.type);
    setCurrency(preset.currencies[0]);
    setIcon(preset.icon);
    setColor(preset.color);
    setError(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);

    const input = {
      name: name.trim(),
      institution: institution.trim() === "" ? null : institution.trim(),
      type,
      currency,
      openingBalance,
      bankNumber: bankNumber.trim() === "" ? null : bankNumber.trim(),
      icon: icon.trim() === "" ? null : icon.trim(),
      color: color.trim() === "" ? null : color.trim(),
      includeInNetWorth,
    };

    const result = await withActionFeedback(
      () => editing ? updateAccount({ ...input, id: account.id }) : createAccount(input),
      "Could not confirm the save. Check Accounts before trying again.",
    );

    setPending(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    router.push("/accounts");
  }

  return (
    <form onSubmit={handleSubmit} className="page-enter space-y-5" aria-busy={pending}>
      {!editing ? (
        <fieldset>
          <legend className="text-ink-muted mb-2 text-sm font-medium">
            Start from a preset
          </legend>
          <div className="flex flex-wrap gap-2">
            {ACCOUNT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset)}
                className="rounded-pill bg-surface text-ink hover:text-brand flex min-h-11 items-center gap-2 px-3.5 text-xs font-medium transition-colors"
              >
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: preset.color }}
                />
                {preset.label}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}

      <Card>
        <CardBody className="space-y-4 pt-5">
          <div>
            <label
              htmlFor="account-name"
              className="text-ink-muted mb-2 block text-sm font-medium"
            >
              Name
            </label>
            <input
              id="account-name"
              type="text"
              required
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="ABA USD"
              className="field-input text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="account-institution"
              className="text-ink-muted mb-2 block text-sm font-medium"
            >
              Institution <span className="normal-case">(optional)</span>
            </label>
            <input
              id="account-institution"
              type="text"
              value={institution}
              onChange={(event) => setInstitution(event.target.value)}
              placeholder="ABA Bank"
              className="field-input text-sm"
            />
          </div>

          <fieldset>
            <legend className="text-ink-muted mb-2 text-sm font-medium">
              Type
            </legend>
            <div className="flex flex-wrap gap-2">
              {ACCOUNT_TYPES.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={type === option}
                  onClick={() => setType(option)}
                  className={cn(
                    "rounded-pill min-h-9 px-4 text-xs font-medium transition-colors",
                    type === option
                      ? "bg-brand text-on-action"
                      : "bg-fill text-ink-muted",
                  )}
                >
                  {ACCOUNT_TYPE_LABELS[option]}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-ink-muted mb-2 text-sm font-medium">
              Currency
            </legend>
            <div className="flex items-center gap-3">
              <div className="segmented-control" role="group" aria-label="Account currency">
                {CURRENCIES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={currency === code}
                    // Fixed after creation: changing it would reinterpret every
                    // amount already recorded against the account.
                    disabled={editing}
                    onClick={() => setCurrency(code)}
                    className={cn(
                      "relative z-10 min-h-8 px-4 text-xs whitespace-nowrap transition-colors",
                      currency === code
                        ? "text-ink font-semibold"
                        : "text-ink-muted font-medium",
                      editing && "opacity-50",
                    )}
                  >
                    {code}
                  </button>
                ))}
              </div>
              <CurrencyBadge currency={currency} />
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="account-opening"
              className="text-ink-muted mb-2 block text-sm font-medium"
            >
              Opening balance <span className="normal-case">(optional)</span>
            </label>
            <input
              id="account-opening"
              type="text"
              inputMode="decimal"
              value={openingBalance}
              onChange={(event) => setOpeningBalance(event.target.value)}
              placeholder={currency === "KHR" ? "0" : "0.00"}
              className="field-input tabular text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="account-bank-number"
              className="text-ink-muted mb-2 block text-sm font-medium"
            >
              Bank account number <span className="normal-case">(optional)</span>
            </label>
            <input
              id="account-bank-number"
              type="text"
              inputMode="numeric"
              maxLength={30}
              value={bankNumber}
              onChange={(event) => setBankNumber(event.target.value)}
              placeholder="010 203 405"
              className="field-input tabular text-sm"
            />
            <p className="caption mt-1.5">
              Remembered to match bank screenshots and PDF statements automatically.
            </p>
          </div>

          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={includeInNetWorth}
              onChange={(event) => setIncludeInNetWorth(event.target.checked)}
              className="size-4 accent-[var(--color-brand)]"
            />
            <span className="text-ink">Count toward net worth</span>
          </label>
        </CardBody>
      </Card>

      {error ? (
        <p role="alert" className="feedback-enter text-outflow flex items-start gap-1.5 text-sm">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : null}

      <Button loading={pending} size="full" type="submit" disabled={pending || name.trim() === ""}>
        {!pending ? <Check size={18} aria-hidden="true" /> : null}
        {pending ? "Saving…" : editing ? "Save changes" : "Add account"}
      </Button>
    </form>
  );
}

/**
 * Render stored minor units back into an editable major-unit string.
 *
 * Display only, and only to prefill the input: the value the user then edits is
 * re-parsed by the money layer on submit rather than being trusted as a number.
 */
function formatMinorForInput(minor: number, currency: CurrencyCode): string {
  if (minor === 0) return "";
  return decimalAmount(money(minor, currency));
}

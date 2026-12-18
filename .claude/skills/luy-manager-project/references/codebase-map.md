# Codebase map

Where things live and, more usefully, where a given change belongs. Generated
against the tree, so if a file below is missing the map is stale.

## Deciding where new code goes

Ask what the code needs, in this order. The first honest answer is the layer.

| It needs | Layer | Directory |
| --- | --- | --- |
| Only numbers and a currency | money | `src/lib/money/` |
| Only domain rules and types | domain | `src/lib/domain/` |
| To read from the database | data | `src/lib/data/` |
| To write, with auth | actions | `src/app/actions/` |
| To render | app / components | `src/app/`, `src/components/` |

If the answer is "a Supabase client" and you are in `money` or `domain`, the logic
is in the wrong layer. Those two stay pure so their tests need no fixtures.

## `src/lib/money/` pure arithmetic

| File | Holds |
| --- | --- |
| `money.ts` | The `Money` type, constructor, arithmetic, splits, `formatMoney`, `roundToCashStep` |
| `currency.ts` | `CURRENCIES`, per-currency metadata: symbol, position, decimals, `cashStep` |
| `exchange.ts` | `ExchangeRate`, `convert`, `totalInBaseCurrency`, `mixedTotal`, `effectiveRate` |
| `index.ts` | Re-exports all three; import from `@/lib/money` |

No React, no I/O, no Supabase. Ever.

## `src/lib/domain/` business rules

| File | Holds |
| --- | --- |
| `types.ts` | Every domain type: `Account`, `AccountBalance`, `Transaction`, `Budget`, `Profile` |
| `accounts.ts` | `balanceOf`, `summarizeNetWorth`, `ACCOUNT_TYPE_LABELS`, `ACCOUNT_PRESETS` |
| `categories.ts` | Shared category catalog, display labels, icons, groups, search aliases and conservative automatic matching |
| `transactions.ts` | `buildTransaction`, `signedAmount`, `summarizeCashFlow`, `spendingByCategory` |
| `transfers.ts` | `planTransfer`, `transferInserts`, `describeTransfer` |
| `account-habits.ts` | `learnAccountHabits`, `rankAccounts`, `usualDestination`: which wallet leads the entry rails, main accounts first |
| `budgets.ts` | Budget periods and progress |
| `screenshot-import.ts` | `buildImportDrafts`: screenshot lines to review drafts (account, category, duplicate, problem) |

Builds rows; never writes them.

## `src/lib/data/` reads

| File | Holds |
| --- | --- |
| `client.ts` | `dataContext()`, `asRow`/`asRows`, the `*_COLUMNS` select lists |
| `mappers.ts` | `Row` to domain type, one `toX` per table, plus `mapRows` |
| `accounts.ts`, `transactions.ts`, `budgets.ts`, `reference.ts` | Query functions |

Two conventions here:

- **Every function needs a demo fallback.** `dataContext()` returns null when
  Supabase is unconfigured, and the function returns `src/lib/demo-data.ts`.
- **An explicit column list needs `asRows()`.** A `*_COLUMNS` template string is
  something the client's generics cannot narrow, so it types the result as an
  error shape. `asRows` is the cast.

## `src/lib/` cross-cutting

| File | Holds |
| --- | --- |
| `auth.ts` | `getUser`, `requireUserId`, `isDemoMode` |
| `validation.ts` | Every Zod schema, `parseMoney`, `firstIssue` |
| `theme.ts` | `CHART_COLORS`, the escape hatch for consumers that cannot read CSS |
| `period.ts` | Month arithmetic, `monthFromParam`, `shiftMonth`, `trailingMonths` |
| `display-currency.ts` | The display-currency cookie |
| `demo-data.ts` | Sample ledger for demo mode |
| `utils.ts` | `cn()` |

## `src/lib/rates/` exchange rates

| File | Holds |
| --- | --- |
| `provider.ts` | Provider chain with fallback, plausibility bounds, `fetchUsdKhrRate` |
| `repository.ts` | `loadUsdKhrRate`, `RateSnapshot`, freshness, `STALE_AFTER_DAYS` |
| `sync.ts` | `syncUsdKhrRate`, the daily job's logic, writes the audit row |

Freshness is not decoration. A stale rate looks identical to a fresh one once
multiplied into a total, so `RateStrip` surfaces the age.

## `src/lib/supabase/` clients

| File | Use from |
| --- | --- |
| `server.ts` | Server components, actions, route handlers. Cookie-based session |
| `client.ts` | Client components. Anon key |
| `admin.ts` | Service role. **Bypasses RLS.** Never import from a client component |
| `env.ts` | `isSupabaseConfigured`, `requireSupabaseServiceEnv` |

## `src/lib/telegram/` the bot

| File | Holds |
| --- | --- |
| `parse.ts` | Pure rules parser, intents, confidence, `CONFIRM_THRESHOLD` |
| `link.ts` | HMAC deep-link tokens, no storage |
| `client.ts` | Bot API calls, `isFromTelegram`, `escapeHtml` |
| `handle.ts` | Intent to ledger write. Service role, so every query is user-scoped |
| `env.ts` | `isTelegramConfigured`, `botUsername` |

See `.claude/skills/luy-manager-telegram/SKILL.md`.

## `src/lib/ai/` model calls

| File | Holds |
| --- | --- |
| `screenshot-reader.ts` | `readTransactionScreenshot` (Groq free plan vision model, strict JSON schema), `isScreenshotImportConfigured` |

Only the image, today's date and category names leave the server. History stays here.

## `src/app/` routes

| Route | Screen |
| --- | --- |
| `/` | Dashboard: rate strip, net worth, metrics, budget, cash flow, categories |
| `/accounts`, `/accounts/new`, `/accounts/[id]/edit` | Accounts |
| `/transactions`, `/transactions/[id]/edit` | Ledger with filters |
| `/add` | Quick add, transfer, split, mixed-currency tenders |
| `/budgets`, `/budgets/new` | Budgets |
| `/reports` | Twelve months, net worth trend, currency split |
| `/add/screenshot` | Screenshot import review list. Hidden without `GROQ_API_KEY` |
| `/settings` | Currency, rate override, Telegram, sign out |
| `/login` | Passwordless. The only screen with no app bar or bottom nav |
| `/api/rates/refresh` | Daily rate job, guarded by `CRON_SECRET` |
| `/api/telegram/webhook` | Bot, guarded by the Telegram secret header |
| `/auth/callback` | PKCE code exchange |

`src/proxy.ts` is the middleware. Its `PUBLIC_PREFIXES` list is what keeps the two
API routes reachable without a session; forgetting to add a new one turns every
delivery into a redirect to `/login`.

## `src/components/`

**Shell:** `site-header.tsx` (the only `h1`), `bottom-nav.tsx`,
`service-worker.tsx`.

**Money display:** `money-amount.tsx` (`MoneyAmount`, `CurrencyBadge`),
`rate-strip.tsx`, `currency-toggle.tsx`, `month-stepper.tsx`.

**Entry:** `quick-add-form.tsx`, `amount-keypad.tsx`, `transfer-form.tsx`,
`tender-editor.tsx` (the mixed-currency case),
`edit-transaction-form.tsx` (the same one-screen surface as Add), `add-entry.tsx`,
`use-main-accounts.ts` (starred main accounts from the account sheet),
`screenshot-import.tsx` (reads screenshots, then the review list).

**Lists:** `transaction-list.tsx`, `transaction-row.tsx`,
`transaction-filters.tsx`, `account-row-actions.tsx`, `budget-row-actions.tsx`.

**Forms:** `account-form.tsx`, `budget-form.tsx`, `manual-rate-form.tsx`,
`login-form.tsx`.

**Charts:** `dashboard/category-breakdown.tsx`,
`dashboard/summary-cards.tsx`, `dashboard/budget-summary-card.tsx`,
`reports/net-worth-trend.tsx`.

**Primitives:** `ui/card.tsx`, `ui/button.tsx`.

**Icons and category selection:** `app-icon.tsx` renders local Lets Icons assets. `category-icon.tsx` resolves category names and legacy keys. `category-picker.tsx` shares the grouped picker across entry, editing, splits and budgets. Never render a stored category icon as text.

Recharts components are client-only, so they render nothing in server HTML. A
chart that looks empty in a static capture is not necessarily broken.

## Tests

Node (`*.test.ts`), pure logic:
`money/money`, `money/exchange`, `domain/accounts`, `domain/budgets`,
`domain/transactions`, `domain/transfers`, `data/mappers`, `rates/provider`,
`telegram/parse`, `telegram/link`, `components/amount-keypad`,
`api/rates/refresh/route`.

jsdom (`*.test.tsx`), rendering:
`components/tender-editor`, `components/transfer-form`.

## Migrations

| File | Adds |
| --- | --- |
| `0001_phase1_core` | Enums, profiles, accounts, categories, merchants, exchange_rates, transactions, tenders, splits, `account_balances`, RLS |
| `0002_seed_defaults` | Default categories and merchant rules on signup, cold-start rate |
| `0003_enforce_account_currency` | The trigger that rejects a currency mismatch |
| `0004_transfer_integrity` | Deferred two-leg transfer check |
| `0005_exchange_rate_sync` | Sync audit table, freshness view, `upsert_global_exchange_rate` |
| `0006_rls_initplan_and_active_accounts` | `(select auth.uid())` rewrite, `counts_toward_net_worth` |
| `0007_phase2_tables` | Budgets, goals, recurring, tags, attachments, settings, notifications, telegram_logs, audit_logs |
| `0008_manual_rate_override` | `upsert_user_exchange_rate`, rate history view |
| `0009_harden_function_exposure` | Revokes EXECUTE on internal SECURITY DEFINER helpers, pins search_path |
| `0010_ledger_query_indexes` | Partial owner and date indexes for the ledger list |
| `0011_telegram_delivery_safety` | Claims each Telegram update id so a retried webhook never writes twice |
| `0012_extended_categories` | Broader default categories, inserting only the missing ones |
| `0013_aba_starter_accounts` | Starter wallets seeded at signup |
| `0014_fractional_riel` | KHR amounts move from whole riel to hundredths, value unchanged |
| `0015_flat_categories` | Flat category catalog, preserving ledger references |
| `0016_performance_indexes` | Covers unindexed foreign keys, drops unused indexes |
| `0017_harden_auto_rls_helper` | Locks down the hosted auto-RLS event trigger helper |
| `0018_restore_ledger_indexes` | Restores ledger and trigger indexes that 0016 dropped |
| `0019_entry_shortcuts` | Pinned entry shortcuts for the Add again strip |
| `0020_main_accounts` | `accounts.is_main`, offered first on entry screens |
| `0021_account_bank_numbers` | `accounts.bank_number`, remembered by screenshot import |

## Skills

| Skill | Read when |
| --- | --- |
| `luy-manager-project` | Working anywhere in this repository |
| `luy-manager-money` | Touching an amount, currency, split or rate |
| `luy-manager-telegram` | Touching the bot or any webhook |

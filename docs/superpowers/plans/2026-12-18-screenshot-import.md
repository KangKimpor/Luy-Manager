# Screenshot Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn screenshots of ABA's Transactions list into reviewed ledger entries, with categories learned from the user's history.

**Architecture:** A free Gemini model reads each screenshot into typed lines. Pure domain code turns lines into review drafts (account, category, duplicate flags). Server actions extract, prepare and save; a client screen at `/add/screenshot` shows the review list.

**Tech Stack:** Next 16.5 server actions, Supabase, Zod 4, Vitest 4, Gemini `generateContent` REST.

**Spec:** `docs/superpowers/specs/2026-12-18-screenshot-import-design.md`

## Global Constraints

- Model: `GEMINI_MODEL` env, default `gemini-3.5-flash-lite`; key `GEMINI_API_KEY`. Free tier only. No key: feature hidden.
- Endpoint `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, header `x-goog-api-key`, image as `inlineData`, `generationConfig.responseMimeType: "application/json"` plus `responseSchema`.
- Amounts travel as text and become money only through `parseMoney`. Currency comes from the account row.
- Only category names go to the model, never history or account names.
- Nothing is written before the user taps "Add N entries". Screenshots are never stored.
- Timezone for screenshot times: `Asia/Phnom_Penh`.
- Each server action call carries one JPEG, long side at most 2000 px, under the 1 MB default body limit.
- No em or en dashes. Colours from tokens. Money scanner stays at 5 low.

## Review Focus

1. Two different people paying the same amount to the same account in the same minute (7:43 PM, 7.15 USD, MAK SOKVISAL and SAO MONYRAKSMEY): both kept, not merged. Test in Task 2.
2. A KHR line mapped to a USD account: refused per row with a plain message, never converted silently. Test in Task 4.
3. "TODAY" header near midnight: the date comes from Phnom Penh today passed in the prompt, and a line dated in the future is rejected. Test in Task 2.
4. The model returns malformed or partial JSON, or an amount like "7,15": the screenshot reports "Could not read this screenshot" and nothing else breaks. Test in Task 3.
5. `bank_number` column missing on the hosted database: import still works without remembering accounts. Test in Task 4.

---

### Task 1: Remember ABA account numbers

**Files:**
- Create: `supabase/migrations/0021_account_bank_numbers.sql`
- Modify: `src/lib/data/accounts.ts`, `src/lib/data/transactions.ts`
- Test: `src/lib/data/import-readers.test.ts`

**Interfaces:**
- Produces: `listAccountBankNumbers(): Promise<Record<string, string>>` (accountId to digits; `{}` in demo mode or on error code `42703`).
- Produces: `listImportCandidates(from: Date, to: Date): Promise<ImportCandidate[]>` where `ImportCandidate = { id: string; accountId: string; amount: number; occurredAt: string; notes: string | null }`, owner-filtered, `deleted_at is null`, `[] ` in demo mode.

- [ ] Migration: `alter table accounts add column bank_number text` with check `bank_number ~ '^[0-9]{6,20}$'`, unique index on `(user_id, bank_number) where bank_number is not null and deleted_at is null`. No policy change (accounts RLS already covers it).
- [ ] Tests with `fakeSupabase`: bank numbers map ids to digits, `42703` yields `{}`; candidates query carries `eq user_id`, `is deleted_at null`, `gte/lte occurred_at`.
- [ ] Implement, run `npx vitest --run --project logic src/lib/data/import-readers.test.ts`, commit.

### Task 2: Pure import matching

**Files:**
- Create: `src/lib/domain/screenshot-import.ts`
- Test: `src/lib/domain/screenshot-import.test.ts`

**Interfaces:**
- Produces types:
  - `ExtractedLine = { direction: "paid" | "received"; counterparty: string; amount: string; currency: CurrencyCode; accountNumber: string; date: string; time: string; categoryGuess: string | null }`
  - `CategorySource = "history" | "ai" | "keyword" | null`
  - `ImportDraft = { key: string; line: ExtractedLine; type: "expense" | "income"; notes: string; occurredAt: string; amount: Money | null; accountId: string | null; accountKnown: boolean; categoryId: string | null; categorySource: CategorySource; duplicate: boolean; include: boolean; problem: string | null }`
- Produces: `normalizeNote(text: string): string` (lowercase, drop a leading "from", strip non-alphanumerics, collapse spaces).
- Produces: `buildImportDrafts(lines: readonly ExtractedLine[], ctx: ImportContext): ImportDraft[]`, with `ImportContext = { accounts: readonly AccountBalance[]; bankNumbers: Readonly<Record<string, string>>; mainAccountIds: readonly string[]; history: readonly EntryHabitLine[]; categories: readonly Category[]; ledger: readonly ImportCandidate[]; timezone: string; now: Date }`.

Rules the tests pin:
- `notes` is the counterparty for paid, `From <counterparty>` for received; `type` is expense or income.
- `occurredAt` = `calendarDateTimeToInstant(`${date}T${time}`, timezone)`; a line later than `now` plus 5 minutes gets `problem: "That date is in the future."` and `include: false`.
- `amount` = `parseMoney(line.amount, line.currency)`; unreadable gives `problem` and `include: false`.
- Account: the account whose `bankNumbers` entry equals the line's digits (`accountKnown: true`); otherwise first main account in the line's currency, else most used active account in that currency (`accountKnown: false`); none gives `problem: "Add a <currency> account first."`.
- Category order: history (same direction, `normalizeNote(notes)` equal, most frequent `categoryId`), then `categoryGuess` matched case-insensitively to a category whose `appliesTo` includes the type, then `resolveCategory(categories, counterparty)` filtered to the type, else null.
- Batch duplicate key: account digits, amount text, date, time, `normalizeNote(counterparty)`, direction. Later copies are dropped from the result.
- Ledger duplicate: same `accountId`, same signed minor amount, and either `|occurredAt` difference| at most 10 minutes or same local day with equal `normalizeNote`. Sets `duplicate: true`, `include: false`.

- [ ] Tests (logic project), including Review Focus 1 (two 7.15 USD receipts, same account and minute, different payers: two drafts) and 3 (future date refused).
- [ ] Implement, run, commit.

### Task 3: Gemini reader

**Files:**
- Create: `src/lib/ai/gemini.ts`
- Test: `src/lib/ai/gemini.test.ts`

**Interfaces:**
- Produces: `isScreenshotImportConfigured(): boolean` (`GEMINI_API_KEY` set).
- Produces: `readTransactionScreenshot(image: { data: string; mimeType: string }, options: { today: string; expenseCategories: string[]; incomeCategories: string[]; fetchImpl?: typeof fetch; model?: string }): Promise<ExtractedLine[]>`.
- Produces: `class ScreenshotReadError extends Error` with user-facing messages.

- [ ] Tests with an injected `fetchImpl`: request URL uses the model and key header; body has `inlineData` then text, `responseMimeType` and `responseSchema`; the prompt contains `today` and the category names; a valid `candidates[0].content.parts[0].text` parses into lines (account digits only, `date` YYYY-MM-DD, `time` HH:MM 24h); 429 throws "The free AI limit is used up for now. Try again in a minute."; malformed JSON, a line failing the Zod schema, or a non-2xx throws "Could not read this screenshot." (Review Focus 4: amount "7,15" in a USD line is rejected by `parseMoney` later, so here assert the schema keeps it as text and Task 2 marks the row as a problem).
- [ ] Implement with a 30 s `AbortSignal.timeout`, then run and commit.

### Task 4: Server actions

**Files:**
- Create: `src/app/actions/screenshot-import.ts`
- Test: `src/app/actions/screenshot-import.test.ts`

**Interfaces:**
- Consumes Tasks 1 to 3.
- Produces: `extractScreenshot(form: FormData): Promise<ActionResult<{ lines: ExtractedLine[] }>>` (field `image`, image MIME, at most 1.5 MB).
- Produces: `prepareImport(lines: ExtractedLine[]): Promise<ActionResult<{ drafts: ImportDraft[] }>>` (at most 200 lines).
- Produces: `saveImport(entries: Array<{ key: string; accountId: string; categoryId: string | null; line: ExtractedLine }>): Promise<ActionResult<{ created: number }>>`.

- [ ] Tests: unauthenticated and unconfigured refusals; `saveImport` re-derives each row from the line (does not trust a client amount), takes currency from the account and refuses a currency mismatch with "<account> holds <currency>, this line is <currency>." (Review Focus 2); writes all rows in one insert with `created_via: "screenshot"`; sets `bank_number` only on an owner-filtered account whose number is empty; a `42703` on that update still returns ok (Review Focus 5); revalidates `/transactions`.
- [ ] Implement following the action shape (caller, re-read, revalidate), run, commit.

### Task 5: Review screen

**Files:**
- Create: `src/app/add/screenshot/page.tsx`, `src/components/screenshot-import.tsx`
- Modify: `src/app/add/page.tsx` (link "From screenshot" when configured and not demo), `src/components/site-header.tsx` (title "From screenshot"), `src/lib/navigation.ts` (form route)
- Test: `src/components/screenshot-import.test.tsx`

- [ ] Tests (components project) with mocked actions: duplicates render unticked with "Already added"; the button reads "Add 2 entries" for two ticked rows and is disabled at zero; a row without a category blocks saving with "Pick a category"; a guessed category shows "(guess)".
- [ ] Implement: file input (`accept="image/*" multiple`), shrink with `createImageBitmap` and a canvas to JPEG 0.85, one `extractScreenshot` per file in sequence with per-file status, then `prepareImport`, then the list with native selects for account (same currency only) and category (same type only).
- [ ] Run, commit.

### Task 6: Ship

- [ ] Apply migration 0021 to the hosted project (MCP `apply_migration`), document `GEMINI_API_KEY` and `GEMINI_MODEL` in `docs/SETUP.md`, update the codebase map's migration table.
- [ ] Full gates: typecheck, lint, test, money scanner (5 low), dashes, skill check, build. Push to main.

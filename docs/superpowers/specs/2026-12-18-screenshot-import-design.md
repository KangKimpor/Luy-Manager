# Add entries from bank screenshots

Approved 2026-12-18. Small project.

## Intent

Typing each ABA payment by hand at the end of the day is the chore. The user
screenshots ABA's Transactions list on their iPhone, adds the screenshots in Luy
Manager, and gets every line as an entry with amount, currency, time, account and
a category learned from their own history. The model must be free.

## Goals

- Read one or more screenshots of ABA's Transactions list ("X USD is paid from
  account 020 137 520", "Received from NAME ... is received to account ...",
  date headers "TODAY" and "17 DEC 2026", times like "7:43 PM").
- Show a review list before anything is saved. One tap adds every ticked row.
- Category comes from the user's own history first; the model only fills gaps,
  and a guessed category is marked "(guess)".
- Catch duplicates: the same line across overlapping screenshots, and lines
  already in the ledger. Duplicates arrive unticked.
- Remember which ABA account number is which app account after the first pick.

## Non-goals

- The native Android app (later), the Telegram bot, other banks' layouts beyond
  what the model happens to read, storing screenshots.

## Anti-goals

- Saving anything without the review tap. A misread amount in the ledger is worse
  than one extra tap.
- Any paid model or paid tier.

## Approaches considered

1. **Free cloud vision model reads the screenshot (picked).** Gemini
   `gemini-3.5-flash-lite` on the free tier: reads images, structured JSON output,
   thinking, free of charge. Trade-off: free-tier content may be used by Google
   to improve its products. The user accepted this ("do whatever as long as it's
   free").
2. On-device OCR plus a fixed ABA text parser. No image leaves the phone, but a
   multi-megabyte OCR bundle, slower, and brittle to layout changes.
3. OpenRouter free models (Gemma 4 and others). Same data terms as Gemini, a
   churning model list and tighter daily caps.

## Design

**Model call.** `generateContent` REST (`v1beta/models/{model}:generateContent`,
`x-goog-api-key`), which Google says remains fully supported. One request per
screenshot: the image as `inlineData`, a prompt with today's date in
Asia/Phnom_Penh (to resolve "TODAY"), and a `responseSchema`. Amounts come back
as text and go through `parseMoney`, never floats. Only the category *names*
are sent, never the user's history. `GEMINI_API_KEY` and optional
`GEMINI_MODEL` (default `gemini-3.5-flash-lite`). Without a key the feature is
hidden. A 429 becomes "The free AI limit is used up for now, try again in a
minute."

**Upload.** The browser shrinks each screenshot to a JPEG (long side at most
2000 px) and sends one per server action call, staying under the 1 MB default
action body limit.

**Three server actions.** `extractScreenshot` (one image to lines, no writes),
`prepareImport` (lines to review drafts: accounts, categories, duplicates) and
`saveImport` (one insert for all ticked rows). Currency comes from the account
row, as everywhere else.

**Categories, in order.** History (normalised note equals normalised
description, same direction, most frequent category among the last 200
entries), then the model's pick from the user's own list, then the existing
keyword and merchant matcher, else none and the row must be picked.

**Duplicates.** Within a batch: same account number, amount, date, time and
description. Against the ledger: same account and signed amount, and either
within 10 minutes or the same local day with the same normalised note.

**Accounts.** Migration 0021 adds `accounts.bank_number` (digits, unique per
owner among live accounts). A line's number selects the account; an unknown
number falls back to the user's main or most used account in that currency and
the row says "Choose account". Saving remembers the chosen account's number
when it has none. If the column is missing, mapping is skipped rather than
failing.

**Entries.** Paid becomes an expense, received becomes income. Notes hold the
merchant name, or "From NAME" for a receipt. Time is the screenshot's date and
time in Asia/Phnom_Penh.

**Screen.** `/add/screenshot`, titled "From screenshot", reached from a link on
Add. A picker, then the review list: tick, description, signed amount, account,
category, time; tapping a row changes its account or category; a sticky
"Add N entries" button.

## Left to the builder

Component structure, the exact prompt wording, and test layout, following the
project skill's layers: pure matching in `src/lib/domain`, the API client in
`src/lib/ai`, writes in `src/app/actions`.

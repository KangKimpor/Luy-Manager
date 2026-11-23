-- =============================================================================
-- Pinned entry shortcuts for the Add again strip.
--
-- Add again is normally learned: a chip appears after the same amount, note and
-- category have been logged three times. A shortcut is the other route, for an
-- entry the person already knows they repeat. It is read alongside the learned
-- chips and listed first, and it creates no ledger rows, so balances and reports
-- are untouched.
--
-- The amount is a positive integer in minor units paired with its currency, the
-- same convention as everywhere else. Direction comes from `type`, not from the
-- sign, because a shortcut is a template for an entry rather than an entry.
-- =============================================================================

create table entry_shortcuts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,

  -- Only the two types the Add screen offers as a one-tap repeat. A transfer
  -- needs two accounts and has no single category.
  type transaction_type not null,
  amount bigint not null,
  currency currency_code not null,
  note text not null,

  -- A shortcut without a category could not be drawn in the strip, so the
  -- category is required and the shortcut goes with it if the category is hard
  -- deleted. Categories are soft deleted in normal use.
  category_id uuid not null references categories (id) on delete cascade,

  -- Optional: the wallet the entry usually comes from. When it is null, or its
  -- currency no longer matches, the Add screen falls back to the first account
  -- in the shortcut's currency.
  account_id uuid references accounts (id) on delete set null,

  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint entry_shortcuts_type_is_repeatable check (type in ('expense', 'income')),
  constraint entry_shortcuts_amount_positive check (amount > 0),
  constraint entry_shortcuts_note_not_blank check (length(trim(note)) > 0 and length(note) <= 500)
);

create index entry_shortcuts_user_id_idx on entry_shortcuts (user_id, sort_order);
-- Covering indexes for the foreign keys, so cascades and set-null stay cheap.
create index entry_shortcuts_category_id_idx on entry_shortcuts (category_id);
create index entry_shortcuts_account_id_idx on entry_shortcuts (account_id) where account_id is not null;

-- One shortcut per amount, note and category, so the strip never shows a twin.
create unique index entry_shortcuts_unique_entry
  on entry_shortcuts (user_id, type, currency, amount, lower(note));

create trigger entry_shortcuts_set_updated_at
  before update on entry_shortcuts
  for each row execute function set_updated_at();

alter table entry_shortcuts enable row level security;

-- The subquery form is evaluated once per statement instead of once per row.
create policy entry_shortcuts_all_own on entry_shortcuts
  for all
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- =============================================================================
-- Main accounts.
--
-- Someone with a dozen wallets still spends from two or three of them. Marking
-- those as main puts them first on the entry screens and makes the top one the
-- default, so the common entry needs no account tap at all. Learned use still
-- orders the main accounts among themselves and everything after them.
--
-- A flag on the account rather than a list in `settings`: it travels with the
-- account, is covered by the existing accounts RLS policies, and goes away with
-- the account without a dangling id. It is deliberately not added to the
-- `account_balances` view, which would mean recreating the view for a
-- preference that no balance depends on; the entry screens read it separately.
-- =============================================================================

alter table accounts
  add column is_main boolean not null default false;

comment on column accounts.is_main is
  'Marked by the person as a main account: offered first and preselected on the entry screens.';

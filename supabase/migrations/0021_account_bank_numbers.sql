-- Bank account numbers on accounts.
--
-- Screenshot import reads lines such as "28.60 USD is paid from account
-- 020 137 520". Remembering which app account holds that number means the user
-- picks it once, on the first import, rather than on every line thereafter.
--
-- Digits only, so "020 137 520" and "020137520" are one number. Unique per
-- owner among live accounts: one number naming two accounts would make the
-- match a guess. Nullable, since most accounts (cash above all) have none.
-- The existing accounts RLS policies cover the column; nothing new is exposed.

alter table accounts add column bank_number text;

alter table accounts
  add constraint accounts_bank_number_digits check (bank_number ~ '^[0-9]{6,20}$');

create unique index accounts_user_bank_number_key
  on accounts (user_id, bank_number)
  where bank_number is not null and deleted_at is null;

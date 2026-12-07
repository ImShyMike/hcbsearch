-- Canceling a card grant sends what's left back to the org as a separate
-- "Returning canceled grant to <name>" transfer. The grant's spending page lists
-- that return with its amount and time, which pairs it with the ledger row.
alter table card_grants add column return_txn_id text;
create index card_grants_return_txn_idx on card_grants (return_txn_id) where return_txn_id is not null;

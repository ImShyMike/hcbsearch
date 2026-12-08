-- Card charges HCB declined, shown at $0 on a grant's spending page. Null on rows fetched before the
-- page was read for it.
alter table card_grant_items add column if not exists declined boolean;
-- Fetch again the grants that have $0 rows, so those learn whether they were declined.
update card_grants set spending_balance_cents = null where id in (select grant_id from card_grant_items where amount_cents = 0);

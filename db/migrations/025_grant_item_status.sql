-- The status badge HCB shows on a grant's spending row while it hasn't settled ('pending', 'declined',
-- 'reversed', ...). Null once settled.
alter table card_grant_items add column status text;
update card_grant_items set status = 'declined' where declined;
-- Before this only declined rows were read, so fetch again the grants whose other $0 rows or recent
-- rows could have another status. Older rows that moved money have settled.
update card_grants set spending_balance_cents = null where id in (
	select grant_id from card_grant_items
	where not coalesce(declined, false) and (amount_cents = 0 or at > now() - interval '30 days')
);
alter table card_grant_items drop column declined;
-- Grants with pending rows are fetched again until those settle.
create index card_grant_items_pending on card_grant_items (grant_id) where status = 'pending';

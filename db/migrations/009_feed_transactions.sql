-- Transactions seen only in the activity feed, not on any org's public ledger.
-- Mostly card grant spending: grants have their own ledger, which HCB doesn't
-- list, but each swipe shows up in the feed with its transaction. These rows
-- are a snapshot from when the event happened.
alter table transactions add column source text not null default 'ledger'
	check (source in ('ledger', 'feed'));
create index transactions_feed_idx on transactions (org_id) where source = 'feed';

-- For feed card charges: when we looked up the card through /card_charges/:id.
alter table transactions add column card_checked_at timestamptz;
create index transactions_card_lookup_idx on transactions (date desc)
	where source = 'feed' and type = 'card_charge' and card_checked_at is null;

-- Swipes on normal cards show up in the feed too, and land on the org's ledger
-- under a new id once they settle. They stay stored, so they aren't added
-- again, but are hidden everywhere.
alter table transactions add column ledger_dup boolean not null default false;
create index transactions_org_card_idx on transactions (org_id, card_id)
	where source = 'ledger' and card_id is not null;

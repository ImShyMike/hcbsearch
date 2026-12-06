-- Receipt and comment counts from a grant's spending page. Feed swipes only
-- have the counts from the moment of the swipe; these are current, so they're
-- copied onto the matched transactions.
alter table card_grant_items
	add column receipt_count integer not null default 0,
	add column receipts_missing boolean not null default false,
	add column comment_count integer not null default 0;

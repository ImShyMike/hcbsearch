-- Card search totals a card's spending across the ledger and the feed (grant
-- cards only spend in the feed); the older index only covers ledger rows.
create index transactions_card_idx on transactions (card_id) where card_id is not null;

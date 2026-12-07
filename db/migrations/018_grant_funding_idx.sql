-- Search marks a grant's funding row as canceled when the grant has a return,
-- which looks grants up by funding_txn_id.
create index card_grants_funding_txn_idx on card_grants (funding_txn_id) where funding_txn_id is not null;

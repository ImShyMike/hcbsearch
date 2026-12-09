-- For status: in search. Most rows have no status (card transactions), so leave those out.
create index transactions_status_idx on transactions (status) where status is not null;

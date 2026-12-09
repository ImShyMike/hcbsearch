-- Searches sort by date desc nulls last, which the old index (date desc, so nulls first) can't give,
-- so listing every transaction read and sorted them all to show 50.
drop index transactions_date_time_idx;
create index transactions_date_time_idx on transactions (date desc nulls last, occurred_at desc nulls last, id);

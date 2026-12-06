-- The best time we have for a transaction. HCB's `date` is a day only; the
-- linked object (transfer, donation...) often has a full timestamp, and the
-- activity feed has one for most new transactions, card charges included.
alter table transactions add column occurred_at timestamptz;
alter table transactions add column time_source text; -- linked | activity

update transactions
set occurred_at = (raw -> type ->> 'date')::timestamptz, time_source = 'linked'
where type is not null and raw -> type ->> 'date' like '%T%';

create index transactions_date_time_idx on transactions (date desc, occurred_at desc nulls last, id);

-- Earliest activity feed event per transaction id. Kept separately because
-- activities can arrive before the transaction is crawled.
create table activity_times (
	txn_id text primary key,
	at timestamptz not null,
	key text
);

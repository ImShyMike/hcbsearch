-- What /transfers/:id said: 'private' (a 403, or a 200 without the other org), 'missing' (404), 'public'
-- or 'odd' (a response we couldn't read).
alter table transactions add column transfer_lookup text;
-- The other org named in a transfer's memo, kept while we don't know that org.
alter table transactions add column other_name text;
alter table transactions add column other_slug text;
create index transactions_other_slug_idx on transactions (other_slug) where other_slug is not null;

-- Orgs only known by name, from their transfers, once HCB said one of those is private.
create table private_orgs (
	slug text primary key,
	name text not null,
	transfers integer not null,
	received_cents bigint not null,
	sent_cents bigint not null,
	first_date date,
	last_date date
);

-- Rows from each small org's public CSV export (/exports/:slug.csv streams for
-- orgs with 300 or fewer transactions). It's the only public source for
-- transaction categories. Rows have no id, so they're matched to transactions
-- by date, amount and memo; txn_id is null when nothing matched.
create table export_rows (
	org_id text not null references orgs (id) on delete cascade,
	n integer not null,
	date date not null,
	memo text,
	amount_cents bigint not null,
	tags text,
	user_id text,
	user_name text,
	category_slug text,
	category_label text,
	txn_id text,
	primary key (org_id, n)
);
create index export_rows_txn_idx on export_rows (txn_id);
alter table orgs add column export_fetched_at timestamptz;

alter table transactions add column category_slug text, add column category_label text;
create index transactions_category_idx on transactions (category_slug);

create extension if not exists pg_trgm;

create table orgs (
	id text primary key,
	slug text not null,
	name text not null,
	category text,
	website text,
	logo text,
	transparent boolean,
	demo_mode boolean,
	frozen boolean,
	balance_cents bigint,
	fee_balance_cents bigint,
	incoming_balance_cents bigint,
	total_raised_cents bigint,
	created_at timestamptz,
	txn_total integer,
	txn_crawled_at timestamptz,
	raw jsonb not null,
	first_seen_at timestamptz not null default now(),
	last_seen_at timestamptz not null default now(),
	stale boolean not null default false
);

create unique index orgs_slug_idx on orgs (slug);
create index orgs_name_trgm_idx on orgs using gin (name gin_trgm_ops);

create table users (
	id text primary key,
	full_name text,
	photo text,
	admin boolean,
	auditor boolean,
	first_seen_at timestamptz not null default now(),
	last_seen_at timestamptz not null default now()
);

create index users_name_trgm_idx on users using gin (full_name gin_trgm_ops);

create table org_members (
	org_id text not null references orgs (id) on delete cascade,
	user_id text not null references users (id) on delete cascade,
	last_seen_at timestamptz not null default now(),
	primary key (org_id, user_id)
);

create index org_members_user_idx on org_members (user_id);

create table transactions (
	id text primary key,
	org_id text not null references orgs (id),
	date date,
	amount_cents bigint not null,
	memo text,
	type text,
	pending boolean not null default false,
	user_id text,
	user_name text,
	beneficiary text,
	donor text,
	source_org_id text,
	card_id text,
	status text,
	tags text[] not null default '{}',
	receipt_count integer not null default 0,
	receipts_missing boolean not null default false,
	comment_count integer not null default 0,
	local_currency text,
	local_amount_cents bigint,
	engine text not null default 'default',
	raw jsonb not null,
	first_seen_at timestamptz not null default now(),
	last_seen_at timestamptz not null default now(),
	search_text text generated always as (
		coalesce(memo, '') || ' ' || coalesce(user_name, '') || ' ' ||
		coalesce(beneficiary, '') || ' ' || coalesce(donor, '')
	) stored
);

create index transactions_org_date_idx on transactions (org_id, date desc);
create index transactions_date_idx on transactions (date desc, id);
create index transactions_user_idx on transactions (user_id);
create index transactions_type_idx on transactions (type);
create index transactions_amount_idx on transactions (abs(amount_cents));
create index transactions_tags_idx on transactions using gin (tags);
create index transactions_search_trgm_idx on transactions using gin (search_text gin_trgm_ops);
create index transactions_memo_trgm_idx on transactions using gin (memo gin_trgm_ops);
create index transactions_user_name_trgm_idx on transactions using gin (user_name gin_trgm_ops);
create index transactions_beneficiary_trgm_idx on transactions using gin (beneficiary gin_trgm_ops);
create index transactions_donor_trgm_idx on transactions using gin (donor gin_trgm_ops);

-- One row per org per crawl, for gate 1: rows fetched vs the API's x-total.
create table crawl_runs (
	id bigserial primary key,
	org_id text not null references orgs (id),
	started_at timestamptz not null default now(),
	finished_at timestamptz,
	pages integer not null default 0,
	rows_fetched integer not null default 0,
	distinct_ids integer not null default 0,
	total_before integer,
	total_after integer,
	error text
);

create index crawl_runs_org_idx on crawl_runs (org_id, started_at desc);

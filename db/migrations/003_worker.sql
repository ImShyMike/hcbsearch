-- Orgs found outside the public list (transparent but unlisted) get listed = false.
alter table orgs add column listed boolean not null default true;
alter table orgs add column count_checked_at timestamptz;
alter table orgs add column last_activity_at timestamptz;
alter table orgs add column count_mismatches integer not null default 0;

alter table transactions add column anonymous boolean not null default false;
update transactions set anonymous = true, donor = 'Anonymous'
where raw -> 'donation' -> 'donor' ->> 'anonymous' = 'true';

-- When we last looked up this transfer on its own to find the other org.
alter table transactions add column transfer_checked_at timestamptz;
create index transactions_unpaired_idx on transactions (id)
	where type = 'transfer' and counterparty_org_id is null and transfer_checked_at is null;

-- Org ids seen somewhere (other ledgers, transfers) that aren't in orgs yet.
create table org_refs (
	id text primary key,
	status text not null default 'pending', -- pending | public | private
	source text,
	first_seen_at timestamptz not null default now(),
	checked_at timestamptz
);

-- Work queue for the worker. One queued job per (kind, org).
create table jobs (
	id bigserial primary key,
	kind text not null, -- full | recent
	org_id text not null references orgs (id) on delete cascade,
	priority integer not null default 0,
	since date, -- for recent: stop once rows are older than this
	run_after timestamptz not null default now(),
	attempts integer not null default 0,
	last_error text,
	started_at timestamptz,
	created_at timestamptz not null default now()
);

create unique index jobs_kind_org_idx on jobs (kind, org_id);
create index jobs_pick_idx on jobs (priority desc, run_after) where started_at is null;

create table scheduler_state (
	name text primary key,
	last_run_at timestamptz,
	cursor text,
	last_result text
);

-- Every public activity event. Transaction times are derived from these.
create table activities (
	id text primary key,
	key text not null,
	created_at timestamptz not null,
	org_id text,
	user_id text,
	txn_id text,
	raw jsonb not null,
	first_seen_at timestamptz not null default now()
);

create index activities_created_idx on activities (created_at desc);
create index activities_org_idx on activities (org_id, created_at desc);
create index activities_user_idx on activities (user_id, created_at desc) where user_id is not null;
create index activities_txn_idx on activities (txn_id, created_at) where txn_id is not null;
create index activities_key_idx on activities (key, created_at desc);

-- Superseded by activities. The history walk starts over to store whole events.
drop table activity_times;
update scheduler_state set cursor = null where name = 'activity-history';

-- Records from the per-org endpoints: cards, transfers, invoices, donations,
-- ACH transfers, checks, wire and Wise transfers, check deposits,
-- reimbursements and fees. Includes ones that never became a transaction
-- (canceled transfers, unpaid invoices...). The same transfer can be listed
-- by both orgs, hence the (id, org_id) key. amount_cents is as HCB gives it,
-- and its sign means different things for different kinds.
create table objects (
	id text not null,
	org_id text not null references orgs (id),
	kind text not null,
	txn_id text,
	status text,
	amount_cents bigint,
	happened_at timestamptz,
	name text, -- card name, recipient, donor or sponsor
	user_id text,
	user_name text,
	other_org_id text,
	raw jsonb not null,
	first_seen_at timestamptz not null default now(),
	last_seen_at timestamptz not null default now(),
	deleted_at timestamptz,
	primary key (id, org_id)
);

create index objects_org_kind_idx on objects (org_id, kind);
create index objects_txn_idx on objects (txn_id) where txn_id is not null;
create index objects_user_idx on objects (user_id) where user_id is not null;
create index objects_other_org_idx on objects (other_org_id) where other_org_id is not null;
create index objects_name_trgm_idx on objects using gin (name gin_trgm_ops);

alter table orgs add column objects_crawled_at timestamptz;

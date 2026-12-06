-- Parent links from each org's sub_organizations.csv. Kept apart from orgs so a
-- link can be stored before the child org is (or when the parent isn't public).
create table org_parents (
	id text primary key,
	parent_id text not null,
	seen_at timestamptz not null default now()
);
create index org_parents_parent_idx on org_parents (parent_id);
alter table orgs add column sub_orgs_checked_at timestamptz;

-- Fields only the directory endpoint has.
alter table orgs
	add column description text,
	add column country_code text,
	add column country text,
	add column continent text,
	add column missions text[],
	add column climate boolean,
	add column partners jsonb,
	add column directory_seen_at timestamptz;

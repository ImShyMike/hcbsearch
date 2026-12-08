-- The tags a parent gives its sub-organizations, from its sub_organizations.csv.
alter table org_parents add column tags text[] not null default '{}';
-- Read the parents' CSVs again to fill them in.
update orgs set sub_orgs_checked_at = null where id in (select parent_id from org_parents);

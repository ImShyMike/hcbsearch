-- Transfers nested in a transaction listing hide their source org, but both
-- sides of a transfer share the linked object's id, so we pair them locally.
alter table transactions rename column source_org_id to counterparty_org_id;
alter table transactions add column linked_id text;
update transactions set linked_id = raw -> type ->> 'id' where type is not null;
create index transactions_linked_idx on transactions (linked_id) where linked_id is not null;

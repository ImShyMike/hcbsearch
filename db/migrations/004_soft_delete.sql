-- Rows HCB no longer lists are marked, not deleted. A row that comes back is unmarked.
alter table transactions add column deleted_at timestamptz;
create index transactions_deleted_idx on transactions (org_id) where deleted_at is not null;

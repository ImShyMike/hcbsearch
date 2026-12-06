-- HCB requests per minute, so a restarted process knows what HCB's
-- 5-minute rate window already holds.
create table hcb_requests (
	minute timestamptz primary key,
	n integer not null
);

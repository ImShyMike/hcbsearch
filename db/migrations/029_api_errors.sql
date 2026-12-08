-- API responses and CSVs that didn't look the way the crawler expects (usually HCB changing
-- something). The status page lists recent ones.
create table api_errors (
	id bigserial primary key,
	endpoint text not null,
	message text not null,
	at timestamptz not null default now()
);
create index api_errors_at_idx on api_errors (at);

-- HTML pages that didn't parse (usually HCB changing a template). The status
-- page warns about recent ones, and a page type pauses itself after 5 in 6 hours.
create table html_errors (
	id bigserial primary key,
	page text not null,
	url text not null,
	message text not null,
	at timestamptz not null default now()
);
create index html_errors_page_idx on html_errors (page, at);

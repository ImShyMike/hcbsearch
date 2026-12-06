-- Two HTML pages the API doesn't cover.
--
-- /:slug/transfers (or /:slug/payments): every outgoing payment with its status,
-- recipient and "For" text, including ones that failed and never reached the
-- ledger. Rows have no id, so they're keyed by kind and creation time, and
-- matched to ledger rows by amount and date; txn_id is null when nothing matched.
create table payments (
	org_id text not null references orgs (id) on delete cascade,
	kind text not null,
	created_at timestamptz not null,
	n integer not null default 0,
	status text,
	name text,
	purpose text,
	amount_cents bigint not null,
	txn_id text,
	primary key (org_id, kind, created_at, n)
);
create index payments_txn_idx on payments (txn_id);
-- payments_state: 'ok', or 'denied' when HCB sends us to its login page.
alter table orgs add column payments_fetched_at timestamptz, add column payments_state text;

-- /:slug/card_grants/card_overview: every card grant with its recipient's first
-- name, purpose, amount and balance. card_id and user_id come from matching the
-- grant's spending page to card charges we already have.
create table card_grants (
	id text primary key,
	org_id text not null references orgs (id) on delete cascade,
	created_at timestamptz not null,
	status text,
	recipient text,
	purpose text,
	amount_cents bigint not null,
	balance_cents bigint not null,
	card_id text,
	user_id text,
	funding_txn_id text,
	spending_fetched_at timestamptz,
	spending_balance_cents bigint,
	first_seen_at timestamptz not null default now(),
	last_seen_at timestamptz not null default now()
);
create index card_grants_org_idx on card_grants (org_id, created_at);
create index card_grants_card_idx on card_grants (card_id) where card_id is not null;
alter table orgs add column card_grants_fetched_at timestamptz;

-- Rows from a grant's spending page (/grants/:id/spending).
create table card_grant_items (
	grant_id text not null references card_grants (id) on delete cascade,
	n integer not null,
	at timestamptz not null,
	kind text,
	memo text,
	amount_cents bigint not null,
	txn_id text,
	primary key (grant_id, n)
);
create index card_grant_items_txn_idx on card_grant_items (txn_id);

alter table transactions add column card_grant_id text;
create index transactions_card_grant_idx on transactions (card_grant_id) where card_grant_id is not null;

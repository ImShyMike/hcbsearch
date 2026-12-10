-- Turning card activity into feed transactions skipped the ones it already had only after
-- reading each event's raw json for its amount, so every run read all of them.
-- This index has the same amount check, so finding the new ones never opens raw.
create index if not exists activities_card_txn_idx on activities (txn_id, created_at) include (org_id)
	where key = 'raw_pending_stripe_transaction.create' and txn_id is not null
		and (raw -> 'transaction' ->> 'amount_cents')::bigint <> 0;

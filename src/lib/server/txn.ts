// One transaction with everything linked to it: the other side of a transfer, HCB's records for it,
// its activity, the card grant and payment behind it, and the merchant of a card transaction.
import { sql } from './db.ts';
import { activityFor, txnRecords } from './records.ts';
import { merchantOf } from './merchants.ts';

export async function loadTxn(id: string) {
	const [txn] = await sql<
		{
			id: string;
			date: string | null;
			amount_cents: number;
			memo: string | null;
			type: string | null;
			pending: boolean;
			status: string | null;
			user_id: string | null;
			user_name: string | null;
			beneficiary: string | null;
			donor: string | null;
			anonymous: boolean;
			card_id: string | null;
			tags: string[];
			category_slug: string | null;
			category_label: string | null;
			receipt_count: number;
			receipts_missing: boolean;
			comment_count: number;
			local_currency: string | null;
			local_amount_cents: number | null;
			linked_id: string | null;
			first_seen_at: Date;
			last_seen_at: Date;
			deleted_at: Date | null;
			occurred_at: Date | null;
			time_source: string | null;
			source: string;
			ledger_dup: boolean;
			never_settled: boolean;
			org_slug: string;
			org_name: string;
			org_listed: boolean;
			counterparty_slug: string | null;
			counterparty_name: string | null;
			private_slug: string | null;
			private_name: string | null;
		}[]
	>`
		select t.id, t.date::text, t.amount_cents::float8 as amount_cents, t.memo, t.type, t.pending, t.status,
			t.user_id, t.user_name, t.beneficiary, t.donor, t.anonymous, t.card_id, t.tags, t.category_slug, t.category_label,
			t.receipt_count, t.receipts_missing, t.comment_count, t.local_currency,
			t.local_amount_cents::float8 as local_amount_cents, t.linked_id, t.first_seen_at, t.last_seen_at, t.deleted_at, t.occurred_at, t.time_source, t.source, t.ledger_dup, t.never_settled,
			o.slug as org_slug, o.name as org_name, o.listed as org_listed,
			c.slug as counterparty_slug, c.name as counterparty_name, p.slug as private_slug, t.other_name as private_name
		from transactions t
		join orgs o on o.id = t.org_id
		left join orgs c on c.id = t.counterparty_org_id
		left join private_orgs p on p.slug = t.other_slug and (t.transfer_lookup is null or t.transfer_lookup = 'private')
		where t.id = ${id}
	`;
	if (!txn) return null;

	// The other side of a transfer, if we have it.
	const other = txn.type === 'transfer' && txn.linked_id
		? await sql<{ id: string; memo: string | null; org_name: string }[]>`
				select t.id, t.memo, o.name as org_name from transactions t join orgs o on o.id = t.org_id
				where t.linked_id = ${txn.linked_id} and t.id <> ${txn.id} limit 1
			`
		: [];

	const [records, activity, grants, payments, merchant] = await Promise.all([
		txnRecords(txn.id, txn.linked_id),
		activityFor({ txn: txn.id }),
		// The grant this swipe was spent from, or the grant this ledger row funded, topped up or returned.
		sql<
			{
				id: string;
				status: string | null;
				recipient: string | null;
				purpose: string | null;
				amount_cents: number;
				balance_cents: number;
				funding_txn_id: string | null;
				funding_memo: string | null;
				funding_cents: number | null;
				return_txn_id: string | null;
				return_memo: string | null;
				return_cents: number | null;
				return_date: string | null;
			}[]
		>`
			select g.id, g.status, g.recipient, g.purpose, g.amount_cents::float8 as amount_cents, g.balance_cents::float8 as balance_cents,
				g.funding_txn_id, f.memo as funding_memo, f.amount_cents::float8 as funding_cents,
				g.return_txn_id, r.memo as return_memo, r.amount_cents::float8 as return_cents, r.date::text as return_date
			from card_grants g
			left join transactions f on f.id = g.funding_txn_id
			left join transactions r on r.id = g.return_txn_id
			where g.id = (select card_grant_id from transactions where id = ${txn.id}) or g.funding_txn_id = ${txn.id} or g.return_txn_id = ${txn.id}
				or g.id = (select grant_id from card_grant_items where txn_id = ${txn.id} and kind = 'Card grant' limit 1)
			limit 1
		`,
		sql<{ status: string | null; name: string | null; purpose: string | null; created_at: Date }[]>`
			select status, name, purpose, created_at from payments where txn_id = ${txn.id} limit 1
		`,
		txn.type === 'card_charge' && txn.memo ? merchantOf(txn.memo) : null
	]);

	return { txn, other: other[0] ?? null, records, activity, grant: grants[0] ?? null, payment: payments[0] ?? null, merchant };
}

export type TxnDetail = NonNullable<Awaited<ReturnType<typeof loadTxn>>>;

// Where one card's or card grant's money went: spending per period and by merchant.
import type { Fragment } from 'postgres';
import { sql } from './db.ts';
import { WEEKLY_UNDER, chartEnd, fillMonths, type Unit } from '../months.ts';

export interface SpendMerchant {
	name: string;
	swipes: number;
	spent: number;
	/** Whether the name is a merchant's, so it has a merchant page. */
	merchant: boolean;
}

export interface GrantItem {
	at: Date;
	kind: string | null;
	memo: string | null;
	amount_cents: number;
	txn_id: string | null;
	receipt_count: number;
	receipts_missing: boolean;
	comment_count: number;
}

/**
 * Spending rows as `s`: day `d`, `amount_cents`, merchant `name` and grouping `key` (null for rows that
 * aren't card transactions).
 */
type Rows = Fragment;

const period = (unit: Unit) => (unit === 'week' ? sql`to_char(date_trunc('week', s.d), 'YYYY-MM-DD')` : sql`to_char(s.d, 'YYYY-MM')`);

async function per(rows: Rows, unit: Unit) {
	const months = await sql<{ month: string; spent: number }[]>`
		select ${period(unit)} as month, (-sum(s.amount_cents))::float8 as spent
		from ${rows} s where s.d is not null
		group by 1 order by 1
	`;
	// Refunds can leave a period below zero; the chart only shows spending.
	return fillMonths(
		months.map((m) => ({ month: m.month, inflow: 0, outflow: Math.max(0, m.spent) })),
		chartEnd(months, unit),
		unit
	);
}

async function spending(rows: Rows, merchantNames: boolean) {
	const [months, merchants] = await Promise.all([
		per(rows, 'month'),
		sql<Omit<SpendMerchant, 'merchant'>[]>`
			select mode() within group (order by s.name) as name, count(*)::int as swipes, (-sum(s.amount_cents))::float8 as spent
			from ${rows} s where s.key is not null
			group by s.key
			having sum(s.amount_cents) < 0
			order by spent desc
			limit 12
		`
	]);
	const unit: Unit = months.length >= WEEKLY_UNDER ? 'month' : 'week';
	return {
		unit,
		months: unit === 'month' ? months : await per(rows, 'week'),
		merchants: merchants.map((m) => ({ ...m, merchant: merchantNames }))
	};
}

/**
 * Card charges from the activity feed still pending a month later never settled: mostly declined
 * charges retried over and over. They aren't money that left.
 */
export const NEVER_SETTLED = sql`(t.source = 'feed' and t.pending and coalesce(t.occurred_at, t.date::timestamptz) < now() - interval '30 days')`;

/** A card's spending, from its transactions. */
export const cardSpending = (id: string) =>
	spending(
		sql`(
			select t.date as d, t.amount_cents, t.merchant as name, case when t.type = 'card_charge' then t.merchant_key end as key
			from transactions t where t.card_id = ${id} and t.deleted_at is null and not t.ledger_dup and not ${NEVER_SETTLED}
		)`,
		true
	);

// A card grant's spending comes from the grant's own spending page on HCB rather than from the swipes
// joined to it, which can include charges that never settled. $0 rows are card verification holds.
const grantRows = (id: string) => sql`(
	select i.at::date as d, i.amount_cents, i.memo as name, case when i.kind = 'Card charge' then lower(i.memo) end as key
	from card_grant_items i where i.grant_id = ${id} and i.kind is distinct from 'Card grant' and i.amount_cents <> 0
)`;

/** A card grant's spending and its spending rows, newest first. */
export async function grantSpending(id: string) {
	const [spent, items] = await Promise.all([
		spending(grantRows(id), false),
		sql<GrantItem[]>`
			select at, kind, memo, amount_cents::float8 as amount_cents, txn_id, receipt_count, receipts_missing, comment_count
			from card_grant_items where grant_id = ${id} and amount_cents <> 0
			order by at desc, n desc
			limit 1000
		`
	]);
	return { ...spent, items: [...items] };
}

// Data for the charts beyond the monthly one: transactions per day, money in and out by kind, and card spending by merchant.
import type { Fragment } from 'postgres';
import { sql } from './db.ts';

/** Rows every chart counts: the ones search shows by default. */
export const COUNTED = sql`t.deleted_at is null and not t.ledger_dup and not t.never_settled`;

export interface Day {
	/** YYYY-MM-DD */
	date: string;
	count: number;
	inflow: number;
	outflow: number;
}

/** Transactions per day over the last 53 weeks, only days that have any, and the last day. */
export async function daily(scope: Fragment): Promise<{ days: Day[]; end: string }> {
	const [days, [{ end }]] = await Promise.all([
		sql<Day[]>`
			select to_char(t.date, 'YYYY-MM-DD') as date, count(*)::int as count,
				coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::float8 as inflow,
				coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as outflow
			from transactions t
			where ${scope} and ${COUNTED} and t.date > current_date - 371 and t.date <= current_date
			group by t.date order by t.date
		`,
		sql<{ end: string }[]>`select to_char(current_date, 'YYYY-MM-DD') as end`
	]);
	return { days: [...days], end };
}

export interface Flow {
	type: string;
	cents: number;
	count: number;
}

/**
 * Money in and out by transaction type, biggest first. Ledger rows only, like the monthly chart: swipes only in
 * HCB's activity feed are mostly card grant spending, which the ledger already counts as the grant.
 */
export async function flows(scope: Fragment): Promise<{ in: Flow[]; out: Flow[] }> {
	const rows = await sql<(Flow & { side: 'in' | 'out' })[]>`
		select case when t.amount_cents > 0 then 'in' else 'out' end as side,
			case when t.type = 'card_force_capture' then 'card_charge' else coalesce(t.type, 'other') end as type,
			sum(abs(t.amount_cents))::float8 as cents, count(*)::int as count
		from transactions t
		where ${scope} and ${COUNTED} and t.source = 'ledger' and t.amount_cents <> 0
		group by 1, 2 order by cents desc
	`;
	const pick = (side: 'in' | 'out') => rows.filter((r) => r.side === side).map(({ type, cents, count }) => ({ type, cents, count }));
	return { in: pick('in'), out: pick('out') };
}

/**
 * Every public organization at once, without the money that only moves around: transfers between two public
 * organizations (each one is in and out once) and HCB Sweeps, HCB moving money between its own bank accounts.
 * What's left in minus out comes close to what the organizations hold.
 */
export const SITE_FLOWS = sql`
	t.org_id in (select id from orgs where not stale and not coalesce(demo_mode, false) and slug <> 'hcb-sweeps')
	and not (t.type = 'transfer' and t.counterparty_org_id is not null)
`;

export interface MerchantSpend {
	name: string;
	spent: number;
	swipes: number;
}

/** Card spending by merchant, card grant swipes included, biggest first, and what the rest add up to. */
export async function merchantSpend(scope: Fragment, limit = 24): Promise<{ merchants: MerchantSpend[]; rest: number; others: number }> {
	const rows = await sql<(MerchantSpend & { n: number })[]>`
		select mode() within group (order by t.merchant) as name, (-sum(t.amount_cents))::float8 as spent, count(*)::int as swipes,
			count(*) over ()::int as n
		from transactions t
		where ${scope} and ${COUNTED} and t.type = 'card_charge' and t.merchant_key is not null
		group by t.merchant_key
		having sum(t.amount_cents) < 0
		order by spent desc
	`;
	const merchants = rows.slice(0, limit).map(({ name, spent, swipes }) => ({ name, spent, swipes }));
	return { merchants, rest: rows.slice(limit).reduce((n, r) => n + r.spent, 0), others: Math.max(0, rows.length - limit) };
}

export interface CountryRow {
	/** ISO 3166-1 alpha-2 */
	code: string;
	name: string;
	orgs: number;
	raised: number;
}

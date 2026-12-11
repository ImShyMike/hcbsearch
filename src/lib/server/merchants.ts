// Card transactions grouped by merchant. HCB has no merchant field, but a swipe's memo is the merchant's name.
// Spellings of one merchant share a key (see merchant-name.ts); `exact` groups by the memo itself instead.
import { sql } from './db.ts';
import { kept } from './kept.ts';
import type { Fragment } from 'postgres';
import { WEEKLY_UNDER, chartEnd, fillMonths, type Unit } from '../months.ts';
import { merchantKey } from '../merchant-name.ts';
import { periodOf } from './records.ts';

const SWIPES = sql`t.type = 'card_charge' and t.deleted_at is null and not t.ledger_dup and not t.never_settled`;

export interface MerchantRow {
	name: string;
	swipes: number;
	spent: number;
	orgs: number;
	last: string | null;
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

/** The swipes at one merchant: every spelling, or only this exact name. */
export const atMerchant = (name: string, exact = false) =>
	exact
		? sql`t.type = 'card_charge' and lower(t.memo) = ${name.toLowerCase()}`
		: sql`t.type = 'card_charge' and t.merchant_key = ${merchantKey(name) ?? ''}`;

// Memos are free text, so a name only counts as a merchant once two organizations swipe there.
// Below that it's often a note like "Pens" or "Blahaj for Neon".
const MERCHANT_MIN_ORGS = 2;

/** The merchant's name when a memo is a merchant (more than one organization swipes there), else null. */
export async function merchantOf(memo: string) {
	const [row] = await sql<{ name: string | null; n: number }[]>`
		select mode() within group (order by t.merchant) as name, count(distinct t.org_id)::int as n
		from transactions t where ${SWIPES} and t.merchant_key = ${merchantKey(memo) ?? ''}
	`;
	return row && row.n >= MERCHANT_MIN_ORGS ? row.name : null;
}

// The full list takes a while to group, and barely changes between visits.
const allMerchants = kept(10 * 60_000, (exact: boolean) => findMerchants('', exact, 500), (exact) => String(exact));

/** Merchants by how many organizations swipe there, optionally narrowed to names containing `q`. */
export async function merchants(q: string, exact = false, limit = 100): Promise<MerchantRow[]> {
	return q ? findMerchants(q, exact, limit) : (await allMerchants(exact)).slice(0, limit);
}

async function findMerchants(q: string, exact: boolean, limit: number): Promise<MerchantRow[]> {
	const name = exact ? sql`t.memo` : sql`t.merchant`;
	const group = exact ? sql`lower(t.memo)` : sql`t.merchant_key`;
	// A search keeps whole merchants: all of one's spellings when any of them matches.
	// The keys are found first; as a subquery Postgres rescans a big merchant once per swipe.
	const keys = q && !exact
		? (
				await sql<{ k: string }[]>`
					select distinct merchant_key as k from transactions
					where type = 'card_charge' and merchant_key is not null and (merchant ilike ${like(q)} or memo ilike ${like(q)})
				`
			).map((r) => r.k)
		: [];
	const match = !q ? sql`` : exact ? sql`and t.memo ilike ${like(q)}` : sql`and t.merchant_key = any(${keys})`;
	const rows = await sql<MerchantRow[]>`
		select mode() within group (order by ${name}) as name, count(*)::int as swipes,
			(-sum(t.amount_cents))::float8 as spent, count(distinct t.org_id)::int as orgs, max(t.date)::text as last
		from transactions t
		where ${SWIPES} and t.memo <> '' ${match}
		group by ${group}
		having count(distinct t.org_id) >= ${MERCHANT_MIN_ORGS}
		order by orgs desc, swipes desc
		limit ${limit}
	`;
	return [...rows];
}

export interface MerchantSummary {
	name: string;
	swipes: number;
	spent: number;
	orgs: number;
	first: string | null;
}

export interface MerchantOrg {
	slug: string;
	name: string;
	logo: string | null;
	swipes: number;
	spent: number;
	last: string | null;
}

export interface MerchantSwipe {
	id: string;
	date: string | null;
	amount_cents: number;
	org_slug: string;
	org_name: string;
	user_id: string | null;
	user_name: string | null;
}

export interface MerchantSpelling {
	name: string;
	swipes: number;
	/** How many names the merchant has in all. */
	total: number;
}

/** Spending per month or week, filled in to now. */
export async function spentPer(where: Fragment, unit: Unit) {
	const rows = await sql<{ month: string; spent: number }[]>`
		select ${periodOf(unit)} as month, (-sum(t.amount_cents))::float8 as spent
		from transactions t where ${where} and t.date is not null
		group by 1 order by 1
	`;
	// Refunds can leave a period below zero; the chart only shows spending.
	return fillMonths(
		rows.map((m) => ({ month: m.month, inflow: 0, outflow: Math.max(0, m.spent) })),
		chartEnd(rows, unit),
		unit
	);
}

/** Totals for the card transactions at a merchant, or undefined when there are none. */
export async function merchantSummary(name: string, exact = false) {
	const [summary] = await sql<MerchantSummary[]>`
		select mode() within group (order by ${exact ? sql`t.memo` : sql`t.merchant`}) as name, count(*)::int as swipes,
			(-sum(t.amount_cents))::float8 as spent, count(distinct t.org_id)::int as orgs, min(t.date)::text as first
		from transactions t where ${SWIPES} and ${atMerchant(name, exact)}
		having count(*) > 0
	`;
	return summary;
}

export async function merchant(name: string, exact = false) {
	const where = sql`${SWIPES} and ${atMerchant(name, exact)}`;
	const [summary, months, orgs, biggest, spellings] = await Promise.all([
		merchantSummary(name, exact),
		spentPer(where, 'month'),
		sql<MerchantOrg[]>`
			select o.slug, o.name, o.logo, count(*)::int as swipes, (-sum(t.amount_cents))::float8 as spent, max(t.date)::text as last
			from transactions t join orgs o on o.id = t.org_id
			where ${where}
			group by o.slug, o.name, o.logo
			order by spent desc
			limit 12
		`,
		sql<MerchantSwipe[]>`
			select t.id, t.date::text, t.amount_cents::float8 as amount_cents, o.slug as org_slug, o.name as org_name,
				t.user_id, t.user_name
			from transactions t join orgs o on o.id = t.org_id
			where ${where}
			order by t.amount_cents asc
			limit 12
		`,
		// The names on the swipes this merchant covers, most used first.
		exact
			? []
			: sql<MerchantSpelling[]>`
					select mode() within group (order by t.memo) as name, count(*)::int as swipes, (count(*) over ())::int as total
					from transactions t where ${where}
					group by lower(t.memo)
					order by swipes desc
					limit 20
				`
	]);
	if (!summary) return null;
	const unit: Unit = months.length >= WEEKLY_UNDER ? 'month' : 'week';
	return {
		summary,
		unit,
		months: unit === 'month' ? months : await spentPer(where, 'week'),
		orgs: [...orgs],
		biggest: [...biggest],
		exact,
		spellings: [...spellings]
	};
}

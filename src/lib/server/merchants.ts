// Card swipes grouped by merchant. HCB has no merchant field, but a swipe's memo is the merchant's name.
import { sql } from './db.ts';
import type { Fragment } from 'postgres';
import { WEEKLY_UNDER, currentPeriod, fillMonths, type Unit } from '../months.ts';
import { periodOf } from './records.ts';

const SWIPES = sql`t.type = 'card_charge' and t.deleted_at is null and not t.ledger_dup`;

export interface MerchantRow {
	name: string;
	swipes: number;
	spent: number;
	orgs: number;
	last: string | null;
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

// Memos are free text, so a name only counts as a merchant once two organizations swipe there.
// Below that it's often a note like "Pens" or "Blahaj for Neon".
const MERCHANT_MIN_ORGS = 2;

/** True when a memo looks like a merchant: more than one organization has swiped there. */
export async function isMerchant(memo: string) {
	const [{ n }] = await sql<{ n: number }[]>`
		select count(*)::int as n from (
			select distinct t.org_id from transactions t where ${SWIPES} and lower(t.memo) = ${memo.toLowerCase()} limit ${MERCHANT_MIN_ORGS}
		) x
	`;
	return n >= MERCHANT_MIN_ORGS;
}

// The full list takes a while to group, and barely changes between visits.
let cached: { at: number; rows: MerchantRow[] } | null = null;
const CACHE_MS = 10 * 60_000;

/** Merchants by how many organizations swipe there, optionally narrowed to names containing `q`. */
export async function merchants(q: string, limit = 100): Promise<MerchantRow[]> {
	if (!q && cached && Date.now() - cached.at < CACHE_MS) return cached.rows.slice(0, limit);
	const rows = await sql<MerchantRow[]>`
		select mode() within group (order by t.memo) as name, count(*)::int as swipes,
			(-sum(t.amount_cents))::float8 as spent, count(distinct t.org_id)::int as orgs, max(t.date)::text as last
		from transactions t
		where ${SWIPES} and t.memo <> '' ${q ? sql`and t.memo ilike ${like(q)}` : sql``}
		group by lower(t.memo)
		having count(distinct t.org_id) >= ${MERCHANT_MIN_ORGS}
		order by orgs desc, swipes desc
		limit ${q ? limit : 500}
	`;
	if (!q) cached = { at: Date.now(), rows: [...rows] };
	return [...rows].slice(0, limit);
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

/** Spending per month or week, filled in to now. */
async function spentPer(where: Fragment, unit: Unit) {
	const rows = await sql<{ month: string; spent: number }[]>`
		select ${periodOf(unit)} as month, (-sum(t.amount_cents))::float8 as spent
		from transactions t where ${where} and t.date is not null
		group by 1 order by 1
	`;
	// Refunds can leave a period below zero; the chart only shows spending.
	return fillMonths(
		rows.map((m) => ({ month: m.month, inflow: 0, outflow: Math.max(0, m.spent) })),
		currentPeriod(unit),
		unit
	);
}

export async function merchant(name: string) {
	const key = name.toLowerCase();
	const where = sql`${SWIPES} and lower(t.memo) = ${key}`;
	const [[summary], months, orgs, biggest] = await Promise.all([
		sql<MerchantSummary[]>`
			select mode() within group (order by t.memo) as name, count(*)::int as swipes,
				(-sum(t.amount_cents))::float8 as spent, count(distinct t.org_id)::int as orgs, min(t.date)::text as first
			from transactions t where ${where}
			having count(*) > 0
		`,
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
		`
	]);
	if (!summary) return null;
	const unit: Unit = months.length >= WEEKLY_UNDER ? 'month' : 'week';
	return {
		summary,
		unit,
		months: unit === 'month' ? months : await spentPer(where, 'week'),
		orgs: [...orgs],
		biggest: [...biggest]
	};
}

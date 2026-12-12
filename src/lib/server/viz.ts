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

export interface Days {
	days: Day[];
	/** The first day shown, for a calendar year; null for the last 53 weeks. */
	start: string | null;
	/** The last day shown. */
	end: string;
	/** The calendar year shown, or null for the last 53 weeks. */
	year: number | null;
	/** Every year with any transactions, newest first. */
	years: number[];
}

/** ?year= for the per-day charts: a calendar year, or null for the last 53 weeks. */
export function yearParam(url: URL): number | null {
	const y = Number(url.searchParams.get('year'));
	return Number.isInteger(y) && y >= 2000 && y <= new Date().getUTCFullYear() ? y : null;
}

/** Transactions per day, only days that have any: over the last 53 weeks, or over one calendar year. */
export async function daily(scope: Fragment, year: number | null = null): Promise<Days> {
	const from = year ? sql`make_date(${year}::int, 1, 1)` : sql`current_date - 370`;
	const to = year ? sql`least(make_date(${year}::int, 12, 31), current_date)` : sql`current_date`;
	const [days, [range]] = await Promise.all([
		sql<Day[]>`
			select to_char(t.date, 'YYYY-MM-DD') as date, count(*)::int as count,
				coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::float8 as inflow,
				coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as outflow
			from transactions t
			where ${scope} and ${COUNTED} and t.date >= ${from} and t.date <= ${to}
			group by t.date order by t.date
		`,
		sql<{ start: string | null; end: string; first: number | null; now: number }[]>`
			select ${year ? sql`to_char(make_date(${year}::int, 1, 1), 'YYYY-MM-DD')` : sql`null`} as start,
				to_char(${to}, 'YYYY-MM-DD') as end,
				extract(year from current_date)::int as now,
				(select extract(year from min(t.date))::int from transactions t where ${scope} and ${COUNTED}) as first
		`
	]);
	const years: number[] = [];
	for (let y = range.now; range.first !== null && y >= range.first; y--) years.push(y);
	return { days: [...days], start: range.start, end: range.end, year, years };
}

export interface Flow {
	type: string;
	cents: number;
	count: number;
}

/**
 * Ledger rows only, like the monthly chart: swipes only in HCB's activity feed are mostly card grant spending, which
 * an org's ledger already counts as the grant. For one person that spending is theirs, so `grantSpending` adds it.
 */
function rowsFor(grantSpending: boolean) {
	return grantSpending ? sql`(t.source = 'ledger' or (t.source = 'feed' and t.card_grant_id is not null))` : sql`t.source = 'ledger'`;
}

/** Money in and out by transaction type, biggest first. */
export async function flows(scope: Fragment, grantSpending = false): Promise<{ in: Flow[]; out: Flow[] }> {
	const rows = await sql<(Flow & { side: 'in' | 'out' })[]>`
		select case when t.amount_cents > 0 then 'in' else 'out' end as side,
			case when t.source = 'feed' then 'grant_card' when t.type = 'card_force_capture' then 'card_charge' else coalesce(t.type, 'other') end as type,
			sum(abs(t.amount_cents))::float8 as cents, count(*)::int as count
		from transactions t
		where ${scope} and ${COUNTED} and ${rowsFor(grantSpending)} and t.amount_cents <> 0
		group by 1, 2 order by cents desc
	`;
	const pick = (side: 'in' | 'out') => rows.filter((r) => r.side === side).map(({ type, cents, count }) => ({ type, cents, count }));
	return { in: pick('in'), out: pick('out') };
}

export interface FlowEnd {
	side: 'in' | 'out';
	type: string;
	/** Who sent it or got it, or null for the rest of that kind put together. */
	name: string | null;
	href: string | null;
	cents: number;
	count: number;
}

/** Names each side shows: the biggest overall, plus each kind's biggest few. The rest is one "everyone else". */
const FLOW_TOP = 10;
const FLOW_EACH = 3;
const FLOW_MAX = 22;

/**
 * Who money came from and went to, by kind: donors, the other org of a transfer, merchants, payees and the people
 * paid back or granted. `q` starts the searches that stand in for names without a page, such as "org:hq".
 */
export async function flowEnds(scope: Fragment, q = '', grantSpending = false): Promise<FlowEnd[]> {
	const rows = await sql<(FlowEnd & { search: boolean })[]>`
		with t as (
			select case when t.amount_cents > 0 then 'in' else 'out' end as side,
				case when t.source = 'feed' then 'grant_card' when t.type = 'card_force_capture' then 'card_charge' else coalesce(t.type, 'other') end as type,
				abs(t.amount_cents) as cents,
				case
					when t.type in ('card_charge', 'card_force_capture') and t.amount_cents < 0 then t.merchant
					when t.type = 'transfer' then coalesce(c.name, t.other_name)
					when t.type in ('donation', 'invoice') then t.donor
					when t.type = 'card_grant' and t.amount_cents < 0 then g.recipient
					when t.type = 'reimbursed_expense' then t.user_name
					when t.type in ('ach_transfer', 'check', 'wire_transfer', 'wise_transfer', 'paypal_transfer') and t.amount_cents < 0 then t.beneficiary
				end as name,
				case
					when t.type = 'transfer' then coalesce('/org/' || c.slug, '/private/' || p.slug)
					when t.type = 'card_grant' and t.amount_cents < 0 then coalesce('/user/' || g.user_id, '/grant/' || g.id)
					when t.type = 'reimbursed_expense' then '/user/' || t.user_id
				end as href
			from transactions t
			left join orgs c on c.id = t.counterparty_org_id
			left join private_orgs p on p.slug = t.other_slug and (t.transfer_lookup is null or t.transfer_lookup = 'private')
			left join card_grants g on g.funding_txn_id = t.id and t.type = 'card_grant'
			where ${scope} and ${COUNTED} and ${rowsFor(grantSpending)} and t.amount_cents <> 0
		),
		-- Two people or orgs can share a name (two different "Acon"s got grants), so a page of their own keeps
		-- them apart. Names with no such page (merchants, unmatched grants) still go together by name.
		keyed as (
			select *, case when href like '/user/%' or href like '/org/%' or href like '/private/%' then href end as who
			from t where name is not null and name <> ''
		),
		named as (
			select side, type, name, coalesce(who, case when count(distinct href) = 1 then min(href) end) as href, sum(cents) as cents, count(*) as n
			from keyed
			group by side, type, name, who
		),
		ranked as (
			select *, row_number() over (partition by side order by cents desc) as overall,
				row_number() over (partition by side, type order by cents desc) as in_kind
			from named
		),
		wanted as (
			select *, row_number() over (partition by side order by (overall <= ${FLOW_TOP} or in_kind <= ${FLOW_EACH}) desc, cents desc) as pick
			from ranked
		),
		folded as (
			select side, type, case when keep then name end as name, case when keep then href end as href, cents, n
			from (select *, (overall <= ${FLOW_TOP} or in_kind <= ${FLOW_EACH}) and pick <= ${FLOW_MAX} as keep from wanted) w
		)
		select side, type, name, href, sum(cents)::float8 as cents, sum(n)::int as count
		from folded
		group by side, type, name, href
		order by cents desc
	`;
	const search = (filter: string) => `/?q=${encodeURIComponent(`${q} ${filter}`.trim())}`;
	const quoted = (name: string) => `"${name.replaceAll('"', '')}"`;
	return rows.map((r) => {
		let href = r.href;
		if (r.name && !href) {
			if (r.type === 'card_charge' || r.type === 'grant_card') href = `/merchant/${encodeURIComponent(r.name)}`;
			else if (['ach_transfer', 'check', 'wire_transfer', 'wise_transfer', 'paypal_transfer'].includes(r.type)) href = `/payee/${encodeURIComponent(r.name)}`;
			else if (r.type === 'donation' || r.type === 'invoice') href = search(`from:${quoted(r.name)}`);
			// One name for several people (two different "Acon"s got grants), so no single page fits: search them.
			else if (r.type === 'card_grant') href = search(`type:card_grant to:${quoted(r.name)}`);
			else if (r.type === 'reimbursed_expense') href = search(`type:reimbursed_expense user:${quoted(r.name)}`);
		}
		return { side: r.side, type: r.type, name: r.name, href, cents: r.cents, count: r.count };
	});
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

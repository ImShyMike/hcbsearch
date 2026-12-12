// Totals across every organization, for the stats page.
import { sql } from './db.ts';
import { kept } from './kept.ts';
import { COUNTED, SITE_FLOWS, daily, flows, type CountryRow } from './viz.ts';

// Types in the donations and spending breakdowns. Bank account rows and HCB
// transfers are left out there: many are moves between accounts or between orgs
// (HCB Sweeps alone moves tens of millions back and forth). Money in and out
// counts everything else, see SITE_FLOWS.
export const IN_TYPES = ['donation', 'invoice'];
export const OUT_TYPES = [
	'card_charge',
	'reimbursed_expense',
	'ach_transfer',
	'card_grant',
	'check',
	'wire_transfer',
	'wise_transfer',
	'paypal_transfer',
	'hcb_fee'
];

export interface CountMonth {
	/** YYYY-MM */
	month: string;
	n: number;
	/** The part of n drawn apart: new people among everyone active. */
	part?: number;
	/** Money behind n, in cents: what the month's card grants were worth. */
	cents?: number;
}

/** Every month from the first one in the rows to this one, with gaps as zero. */
function fillMonths(rows: readonly CountMonth[]): CountMonth[] {
	if (!rows.length) return [];
	const by = new Map(rows.map((r) => [r.month, r]));
	const out: CountMonth[] = [];
	const now = new Date();
	const last = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
	let [y, m] = rows[0].month.split('-').map(Number);
	for (let key = rows[0].month; key <= last; ) {
		out.push(by.get(key) ?? { month: key, n: 0, ...(rows[0].part !== undefined && { part: 0 }), ...(rows[0].cents !== undefined && { cents: 0 }) });
		m += 1;
		if (m > 12) [y, m] = [y + 1, 1];
		key = `${y}-${String(m).padStart(2, '0')}`;
	}
	return out;
}

/** New organizations, people spending money (new ones apart) and card grants made, by month. */
async function growth() {
	const [orgs, people, grants] = await Promise.all([
		sql<CountMonth[]>`
			select to_char(created_at, 'YYYY-MM') as month, count(*)::int as n from orgs
			where created_at is not null and not coalesce(demo_mode, false)
			group by 1 order by 1
		`,
		// A person counts in a month when money left an organization through them: their card, their
		// reimbursement, a transfer they sent. Card grant spending only lives in HCB's activity feed.
		sql<CountMonth[]>`
			with active as (
				select t.user_id, date_trunc('month', t.date) as m from transactions t
				where t.user_id is not null and t.amount_cents < 0 and t.date is not null and ${COUNTED}
					and (t.source = 'ledger' or (t.source = 'feed' and t.card_grant_id is not null))
				group by 1, 2
			),
			first as (select user_id, min(m) as m from active group by 1)
			select to_char(a.m, 'YYYY-MM') as month, count(*)::int as n, count(*) filter (where f.m = a.m)::int as part
			from active a join first f using (user_id)
			group by a.m order by a.m
		`,
		sql<CountMonth[]>`
			select to_char(created_at, 'YYYY-MM') as month, count(*)::int as n, coalesce(sum(amount_cents), 0)::float8 as cents
			from card_grants where created_at is not null
			group by 1 order by 1
		`
	]);
	return { orgs: fillMonths(orgs), people: fillMonths(people), grants: fillMonths(grants) };
}

async function compute() {
	const live = sql`t.source = 'ledger' and t.deleted_at is null and not o.stale`;
	const [[totals], types, years, top, categories, countries, grants, map, days, money, growing] = await Promise.all([
		sql<{ orgs: number; balance: number; txns: number; first: string | null }[]>`
			select (select count(*)::int from orgs where not stale and not coalesce(demo_mode, false)) as orgs,
				(select coalesce(sum(balance_cents), 0)::float8 from orgs where not stale) as balance,
				(select count(*)::int from transactions t join orgs o on o.id = t.org_id where ${live}) as txns,
				(select min(t.date)::text from transactions t join orgs o on o.id = t.org_id where ${live}) as first
		`,
		sql<{ type: string; n: number; total: number }[]>`
			select t.type, count(*)::int as n, sum(t.amount_cents)::float8 as total
			from transactions t join orgs o on o.id = t.org_id
			where ${live} and t.type in ${sql([...IN_TYPES, ...OUT_TYPES])}
			group by t.type
		`,
		sql<{ year: number; inflow: number; outflow: number; moneyIn: number; moneyOut: number; n: number }[]>`
			select extract(year from t.date)::int as year,
				coalesce(sum(t.amount_cents) filter (where t.type in ${sql(IN_TYPES)}), 0)::float8 as inflow,
				coalesce(-sum(t.amount_cents) filter (where t.type in ${sql(OUT_TYPES)}), 0)::float8 as outflow,
				coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0 and ${SITE_FLOWS} and ${COUNTED}), 0)::float8 as "moneyIn",
				coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0 and ${SITE_FLOWS} and ${COUNTED}), 0)::float8 as "moneyOut",
				count(*)::int as n
			from transactions t join orgs o on o.id = t.org_id
			where ${live} and t.date is not null
			group by 1 order by 1
		`,
		sql<{ slug: string; name: string; balance: number }[]>`
			select slug, name, balance_cents::float8 as balance from orgs
			where not stale and balance_cents is not null order by balance_cents desc limit 10
		`,
		sql<{ category: string | null; n: number; balance: number }[]>`
			select category, count(*)::int as n, coalesce(sum(balance_cents), 0)::float8 as balance from orgs
			where not stale and not coalesce(demo_mode, false) group by 1 order by 3 desc
		`,
		sql<{ country: string; n: number }[]>`
			select country, count(*)::int as n from orgs
			where not stale and country is not null group by 1 order by 2 desc, 1 limit 10
		`,
		// Money goes back to the organization as negative grant rows on the spending page: canceled or
		// expired grants, and early returns. Whatever isn't back or still on the card was spent.
		sql<{ status: string | null; n: number; given: number; back: number; balance: number }[]>`
			with back as (
				select grant_id, -sum(amount_cents) as cents from card_grant_items
				where kind = 'Card grant' and amount_cents < 0 group by 1
			)
			select g.status, count(*)::int as n, sum(g.amount_cents)::float8 as given,
				coalesce(sum(b.cents), 0)::float8 as back, sum(g.balance_cents)::float8 as balance
			from card_grants g left join back b on b.grant_id = g.id
			group by 1 order by 2 desc
		`,
		sql<CountryRow[]>`
			select country_code as code, mode() within group (order by country) as name, count(*)::int as orgs,
				coalesce(sum(total_raised_cents), 0)::float8 as raised
			from orgs where not stale and not coalesce(demo_mode, false) and country_code is not null
			group by 1 order by 3 desc
		`,
		daily(sql`t.source = 'ledger'`),
		flows(SITE_FLOWS),
		growth()
	]);
	const byType = new Map(types.map((t) => [t.type, t]));
	const pick = (list: string[], sign: number) =>
		list
			.map((type) => ({ type, n: byType.get(type)?.n ?? 0, total: sign * (byType.get(type)?.total ?? 0) }))
			.filter((t) => t.n > 0)
			.sort((a, b) => b.total - a.total);
	return {
		totals,
		incoming: pick(IN_TYPES, 1),
		outgoing: pick(OUT_TYPES, -1),
		years: [...years],
		top: [...top],
		categories: [...categories],
		countries: [...countries],
		grants: [...grants],
		map: [...map],
		days,
		flows: money,
		growth: growing,
		at: new Date()
	};
}

// The sums scan every transaction, and nothing here needs to be up to the second.
/** The stats, kept for five minutes. */
export const siteStats = kept(5 * 60_000, compute);

/** The site's per-day charts for one calendar year, kept like the stats. */
export const siteDaily = kept(
	5 * 60_000,
	(year: number) => daily(sql`t.source = 'ledger'`, year),
	(year) => String(year)
);

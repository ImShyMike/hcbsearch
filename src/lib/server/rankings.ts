// Organizations ranked by money in, money out, transactions, balance or total raised. Organizations
// only, never people. Shared by /rankings and the MCP leaderboard tool.
import { sql } from './db';
import { kept } from './kept';
import { IN_TYPES, OUT_TYPES } from './stats';

export const RANK_BY = ['donations_and_invoices', 'spent', 'transactions', 'balance', 'total_raised'] as const;
export type RankBy = (typeof RANK_BY)[number];

export const isRankBy = (s: string | null): s is RankBy => (RANK_BY as readonly string[]).includes(s ?? '');

/** Balance and total raised are today's figures, so dates don't apply to them. */
export const usesDates = (by: RankBy) => by !== 'balance' && by !== 'total_raised';

export interface RankRow {
	slug: string;
	name: string;
	category: string | null;
	country: string | null;
	value: number;
}

export interface RankQuery {
	by: RankBy;
	/** Inclusive, YYYY-MM-DD. */
	from?: string | null;
	to?: string | null;
	category?: string | null;
	country?: string | null;
	limit: number;
}

/** Kept for five minutes per ranking. */
export const rankOrgs = kept(5 * 60_000, rank, (q: RankQuery) => JSON.stringify(q));

async function rank({ by, from, to, category, country, limit }: RankQuery): Promise<RankRow[]> {
	let orgWhere = sql`not o.stale and not coalesce(o.demo_mode, false)`;
	if (category) orgWhere = sql`${orgWhere} and o.category = ${category.toLowerCase().replace(/[\s-]+/g, '_')}`;
	if (country) orgWhere = sql`${orgWhere} and o.country ilike ${country.replace(/[\\%_]/g, (c) => '\\' + c)}`;
	if (!usesDates(by)) {
		const column = by === 'balance' ? sql`o.balance_cents` : sql`o.total_raised_cents`;
		return sql<RankRow[]>`
			select o.slug, o.name, o.category, o.country, ${column}::float8 as value from orgs o
			where ${orgWhere} and ${column} is not null order by ${column} desc, o.name limit ${limit}
		`;
	}
	const types = by === 'donations_and_invoices' ? IN_TYPES : by === 'spent' ? OUT_TYPES : null;
	const value = by === 'donations_and_invoices' ? sql`sum(t.amount_cents)` : by === 'spent' ? sql`-sum(t.amount_cents)` : sql`count(*)`;
	return sql<RankRow[]>`
		select o.slug, o.name, o.category, o.country, ${value}::float8 as value
		from transactions t join orgs o on o.id = t.org_id
		where ${orgWhere} and t.source = 'ledger' and t.deleted_at is null
			${types ? sql`and t.type in ${sql(types)}` : sql``}
			${from ? sql`and t.date >= ${from}::date` : sql``}
			${to ? sql`and t.date <= ${to}::date` : sql``}
		group by o.id, o.slug, o.name, o.category, o.country
		having ${value} > 0
		order by value desc, o.name limit ${limit}
	`;
}

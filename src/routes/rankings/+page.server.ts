import { sql } from '#lib/server/db.ts';
import { isRankBy, rankOrgs, usesDates } from '#lib/server/rankings.ts';
import type { PageServerLoad } from './$types';

const FIRST_YEAR = 2018;

export const load: PageServerLoad = async ({ url }) => {
	const sp = url.searchParams;
	const byParam = sp.get('by');
	const by = isRankBy(byParam) ? byParam : 'donations_and_invoices';
	const thisYear = new Date().getUTCFullYear();
	const yearParam = Number(sp.get('year'));
	const year = usesDates(by) && yearParam >= FIRST_YEAR && yearParam <= thisYear ? yearParam : null;
	const category = sp.get('category')?.trim() || null;
	const country = sp.get('country')?.trim() || null;
	const [rows, categories, countries] = await Promise.all([
		rankOrgs({ by, from: year ? `${year}-01-01` : null, to: year ? `${year}-12-31` : null, category, country, limit: 50 }),
		sql<{ category: string }[]>`select category from orgs where not stale and category is not null group by 1 order by count(*) desc`,
		sql<{ country: string }[]>`select country from orgs where not stale and country is not null group by 1 order by count(*) desc, 1`
	]);
	return {
		by,
		dated: usesDates(by),
		year,
		category,
		country,
		rows: [...rows],
		years: Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, i) => thisYear - i),
		categories: categories.map((c) => c.category),
		countries: countries.map((c) => c.country)
	};
};

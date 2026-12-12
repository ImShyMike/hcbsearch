import { siteDaily, siteStats } from '#lib/server/stats.ts';
import { yearParam } from '#lib/server/viz.ts';
import type { PageServerLoad } from './$types';

const TABS = ['money', 'growth', 'daily', 'orgs', 'grants'] as const;
type StatsTab = (typeof TABS)[number];

// Everything comes from one kept result, but a page only carries its own tab's part of it.
export const load: PageServerLoad = async ({ url }) => {
	// Links from before the tabs carry only a year, which only the daily charts use.
	const asked = url.searchParams.get('tab') ?? (url.searchParams.has('year') ? 'daily' : null);
	const tab: StatsTab = TABS.find((t) => t === asked) ?? 'money';
	const year = tab === 'daily' ? yearParam(url) : null;
	const [s, days] = await Promise.all([siteStats(), year ? siteDaily(year) : null]);
	return {
		tab,
		totals: s.totals,
		at: s.at,
		money: tab === 'money' ? { flows: s.flows, incoming: s.incoming, outgoing: s.outgoing, years: s.years } : null,
		growth: tab === 'growth' ? s.growth : null,
		days: tab === 'daily' ? (days ?? s.days) : null,
		orgs: tab === 'orgs' ? { map: s.map, top: s.top, categories: s.categories, countries: s.countries } : null,
		grants: tab === 'grants' ? s.grants : null
	};
};

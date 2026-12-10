import { siteDaily, siteStats } from '#lib/server/stats.ts';
import { yearParam } from '#lib/server/viz.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const year = yearParam(url);
	const [stats, days] = await Promise.all([siteStats(), year ? siteDaily(year) : null]);
	return days ? { ...stats, days } : stats;
};

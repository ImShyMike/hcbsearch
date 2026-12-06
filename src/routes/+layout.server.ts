import { sql } from '#lib/server/db.ts';
import type { LayoutServerLoad } from './$types';

// Matches the worker's pause rule: 5 parse failures in 6 hours.
const PAUSE_AT = 5;
let cached: { at: number; paused: string[] } | null = null;

/** HTML scrapers that paused themselves, checked at most once a minute. */
async function pausedScrapers(): Promise<string[]> {
	if (cached && Date.now() - cached.at < 60_000) return cached.paused;
	const rows = await sql<{ page: string }[]>`
		select page from html_errors where at > now() - interval '6 hours'
		group by page having count(*) >= ${PAUSE_AT}
	`;
	cached = { at: Date.now(), paused: rows.map((r) => r.page) };
	return cached.paused;
}

export const load: LayoutServerLoad = async () => {
	const paused = await pausedScrapers();
	const stale: string[] = [];
	if (paused.includes('payments')) stale.push('Payment details');
	if (paused.includes('card-grants') || paused.includes('grant-spending')) stale.push('Card grant details');
	return { stale };
};

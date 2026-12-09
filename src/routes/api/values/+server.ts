import { error, json } from '@sveltejs/kit';
import { filterValues, VALUE_KEYS, type FilterValue } from '#lib/server/values.ts';
import type { FilterKey } from '#lib/search/query.ts';
import type { RequestHandler } from './$types';

// Typing asks again on most keys, and most searches are the same few, so keep answers a minute.
const cache = new Map<string, { at: number; values: Promise<FilterValue[] | null> }>();
const TTL = 60_000;

/** Values for the filter being typed: ?key=status&v=man&q=type:check_deposit&in=/org/hq */
export const GET: RequestHandler = async ({ url }) => {
	const key = url.searchParams.get('key') as FilterKey;
	if (!VALUE_KEYS.includes(key)) error(400, 'No values for this filter');
	const typed = (url.searchParams.get('v') ?? '').slice(0, 100);
	const query = (url.searchParams.get('q') ?? '').slice(0, 500);
	const path = (url.searchParams.get('in') ?? '/').slice(0, 300);

	const id = JSON.stringify([key, typed.toLowerCase(), query, path]);
	const now = Date.now();
	let hit = cache.get(id);
	if (!hit || now - hit.at > TTL) {
		if (cache.size > 2000) for (const [k, v] of cache) if (now - v.at > TTL || cache.size > 1500) cache.delete(k);
		hit = { at: now, values: filterValues(key, typed, query, path) };
		hit.values.catch(() => cache.delete(id));
		cache.set(id, hit);
	}
	const values = await hit.values;
	if (!values) error(404, 'Not a search page');
	return json({ values }, { headers: { 'cache-control': 'private, max-age=60' } });
};

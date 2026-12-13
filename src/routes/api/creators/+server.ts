import { json } from '@sveltejs/kit';
import { findCreators, type CreatorHit } from '#lib/server/orgs.ts';
import type { RequestHandler } from './$types';

// Typing asks again on every key, so keep answers a minute.
const cache = new Map<string, { at: number; creators: Promise<CreatorHit[]> }>();
const TTL = 60_000;

/** People who made orgs, by name, for the creator: filter: ?v=alex */
export const GET: RequestHandler = async ({ url }) => {
	const typed = (url.searchParams.get('v') ?? '').trim().toLowerCase().slice(0, 100);
	if (typed.length < 2) return json({ creators: [] });
	const now = Date.now();
	let hit = cache.get(typed);
	if (!hit || now - hit.at > TTL) {
		if (cache.size > 2000) for (const [k, v] of cache) if (now - v.at > TTL || cache.size > 1500) cache.delete(k);
		hit = { at: now, creators: findCreators(typed) };
		hit.creators.catch(() => cache.delete(typed));
		cache.set(typed, hit);
	}
	return json({ creators: await hit.creators }, { headers: { 'cache-control': 'private, max-age=60' } });
};

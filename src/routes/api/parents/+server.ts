import { json } from '@sveltejs/kit';
import { findParents } from '#lib/server/orgs.ts';
import type { RequestHandler } from './$types';

/** Orgs with sub-organizations, by name or slug, for the parent: filter: ?v=ysws */
export const GET: RequestHandler = async ({ url }) => {
	const typed = (url.searchParams.get('v') ?? '').trim().slice(0, 100);
	if (typed.length < 2) return json({ parents: [] });
	return json({ parents: await findParents(typed) }, { headers: { 'cache-control': 'private, max-age=60' } });
};

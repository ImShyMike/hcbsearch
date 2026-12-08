// /feed.atom: the newest transactions across organizations, or only those matching ?q= (the search box's syntax).
import { atom, atomResponse, feedTxns } from '#lib/server/atom.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, request }) => {
	const q = (url.searchParams.get('q') ?? '').slice(0, 500);
	const page = new URL('/', url.origin);
	if (q) page.searchParams.set('q', q);
	const rows = await feedTxns(q);
	const body = atom({ title: q ? `“${q}” · HCB Search` : 'Transactions · HCB Search', self: url.href, page: page.href, origin: url.origin, withOrg: true }, rows);
	return atomResponse(body, request);
};

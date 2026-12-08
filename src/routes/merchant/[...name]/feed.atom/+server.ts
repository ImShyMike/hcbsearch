// /merchant/<name>/feed.atom: the newest card transactions at a merchant, or only those matching ?q=.
import { error } from '@sveltejs/kit';
import { atMerchant, merchantSummary } from '#lib/server/merchants.ts';
import { atom, atomResponse, feedTxns } from '#lib/server/atom.ts';
import { merchantHref } from '#lib/format.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, request }) => {
	const exact = url.searchParams.has('exact');
	const summary = await merchantSummary(params.name, exact);
	if (!summary) error(404, 'No card transactions at this merchant');
	const q = (url.searchParams.get('q') ?? '').slice(0, 500);
	const page = new URL(merchantHref(summary.name, exact), url.origin);
	if (q) page.searchParams.set('q', q);
	const rows = await feedTxns(q, [atMerchant(params.name, exact)]);
	const title = q ? `${summary.name}: “${q}” · HCB Search` : `Card transactions at ${summary.name} · HCB Search`;
	return atomResponse(atom({ title, self: url.href, page: page.href, origin: url.origin, withOrg: true }, rows), request);
};

// /org/<slug>/feed.atom: an organization's newest transactions, or only those matching ?q=.
import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { findOrg } from '#lib/server/orgs.ts';
import { atom, atomResponse, feedTxns } from '#lib/server/atom.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, request }) => {
	const org = await findOrg(params.slug);
	if (!org) error(404, 'Organization not found');
	const q = (url.searchParams.get('q') ?? '').slice(0, 500);
	const page = new URL(`/org/${org.slug}`, url.origin);
	if (q) page.searchParams.set('q', q);
	const rows = await feedTxns(q, [sql`t.org_id = ${org.id}`]);
	const title = q ? `${org.name}: “${q}” · HCB Search` : `${org.name} · HCB Search`;
	return atomResponse(atom({ title, self: url.href, page: page.href, origin: url.origin, withOrg: false }, rows), request);
};

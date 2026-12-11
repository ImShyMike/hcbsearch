// Who money came from and went to, for the detailed money flow chart: ?org=<slug>, ?user=<id> or ?site.
import { error, json } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { kept } from '#lib/server/kept.ts';
import { findOrg } from '#lib/server/orgs.ts';
import { findUser } from '#lib/server/users.ts';
import { flowEnds, SITE_FLOWS } from '#lib/server/viz.ts';
import type { RequestHandler } from './$types';

// Every org at once takes a while, and /stats is kept for minutes anyway.
const siteEnds = kept(10 * 60_000, () => flowEnds(SITE_FLOWS));

export const GET: RequestHandler = async ({ url }) => {
	const p = url.searchParams;
	const headers = { 'x-robots-tag': 'noindex' };
	if (p.has('site')) return json(await siteEnds(), { headers });
	const slug = p.get('org');
	if (slug) {
		const org = await findOrg(slug);
		if (!org) error(404, 'Organization not found');
		return json(await flowEnds(sql`t.org_id = ${org.id}`, `org:${org.slug}`), { headers });
	}
	const id = p.get('user') ?? '';
	const user = /^usr_[A-Za-z0-9]{1,20}$/.test(id) ? await findUser(id) : null;
	if (!user) error(404, 'User not found');
	return json(await flowEnds(sql`t.user_id = ${user.id}`, `user:${user.id}`, true), { headers });
};

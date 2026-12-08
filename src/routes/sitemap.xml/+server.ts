// Organizations and the merchants many of them use. People and transactions are left out on purpose:
// they're reachable from these pages, but search engines shouldn't list them.
import { sql } from '#lib/server/db.ts';
import { merchants } from '#lib/server/merchants.ts';
import { merchantHref } from '#lib/format.ts';
import type { RequestHandler } from './$types';

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

export const GET: RequestHandler = async ({ url }) => {
	const [orgs, top] = await Promise.all([
		sql<{ slug: string; at: Date | null }[]>`
			select slug, greatest(last_activity_at, txn_crawled_at) as at from orgs where not stale and listed order by slug
		`,
		merchants('')
	]);
	const entry = (path: string, at?: Date | null) =>
		`<url><loc>${xml(url.origin + path)}</loc>${at ? `<lastmod>${at.toISOString().slice(0, 10)}</lastmod>` : ''}</url>`;
	const body = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		entry('/'),
		entry('/merchants'),
		entry('/stats'),
		entry('/rankings'),
		entry('/transfers'),
		...orgs.map((o) => entry(`/org/${encodeURIComponent(o.slug)}`, o.at)),
		...top.map((m) => entry(merchantHref(m.name))),
		'</urlset>',
		''
	].join('\n');
	return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};

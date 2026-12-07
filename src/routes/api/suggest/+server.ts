// Suggestions for the browser's address bar (OpenSearch): organization names only.
import { json } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

export const GET: RequestHandler = async ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	if (q.length < 2) return json([q, []]);
	const rows = await sql<{ name: string }[]>`
		select name from orgs
		where not stale and name ilike ${like(q)}
		order by (lower(name) like ${q.toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c) + '%'}) desc, balance_cents desc nulls last
		limit 8
	`;
	return json([q, rows.map((r) => r.name)], {
		headers: { 'content-type': 'application/x-suggestions+json', 'cache-control': 'public, max-age=300' }
	});
};

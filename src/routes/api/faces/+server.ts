// Photos and logos for lists that only carry ids: ?u=usr_a,usr_b&o=slug-a,slug-b (up to 100 each).
import { json } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

const list = (v: string | null) => [...new Set((v ?? '').split(',').filter((s) => /^[A-Za-z0-9_-]{1,80}$/.test(s)))].slice(0, 100);

export const GET: RequestHandler = async ({ url }) => {
	const users = list(url.searchParams.get('u'));
	const orgs = list(url.searchParams.get('o'));
	const [u, o] = await Promise.all([
		users.length ? sql<{ id: string; photo: string | null }[]>`select id, photo from users where id = any(${users})` : [],
		orgs.length ? sql<{ slug: string; logo: string | null }[]>`select slug, logo from orgs where slug = any(${orgs})` : []
	]);
	return json(
		{ users: Object.fromEntries(u.map((r) => [r.id, r.photo])), orgs: Object.fromEntries(o.map((r) => [r.slug, r.logo])) },
		{ headers: { 'cache-control': 'public, max-age=3600' } }
	);
};

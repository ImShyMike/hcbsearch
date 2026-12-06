import { sql } from '#lib/server/db.ts';
import { ACTIVITY_GROUPS, isActivityGroup } from '#lib/activity.ts';
import type { PageServerLoad } from './$types';

const PER_PAGE = 100;

export interface FeedRow {
	id: string;
	key: string;
	created_at: Date;
	org_slug: string | null;
	org_name: string | null;
	user_id: string | null;
	user_name: string | null;
	txn_id: string | null;
	txn_memo: string | null;
	amount_cents: number | null;
}

/** "2026-12-06T20:39:18.000Z_act_xyz" → the time and id to page from. */
function parseCursor(s: string | null): { at: Date; id: string } | null {
	const m = s ? /^(.+)_(act_[A-Za-z0-9]+)$/.exec(s) : null;
	if (!m) return null;
	const at = new Date(m[1]);
	return Number.isNaN(at.getTime()) ? null : { at, id: m[2] };
}

export const load: PageServerLoad = async ({ url }) => {
	const kindParam = url.searchParams.get('kind');
	const kind = isActivityGroup(kindParam) ? kindParam : null;
	const before = parseCursor(url.searchParams.get('before'));

	const kindWhere = kind
		? sql`(${ACTIVITY_GROUPS[kind].prefixes.map((p) => sql`a.key like ${p.replace(/_/g, '\\_') + '%'}`).reduce((x, y) => sql`${x} or ${y}`)})`
		: sql`true`;
	const beforeWhere = before ? sql`(a.created_at, a.id) < (${before.at}, ${before.id})` : sql`true`;

	const rows = await sql<FeedRow[]>`
		select a.id, a.key, a.created_at, o.slug as org_slug, o.name as org_name,
			a.user_id, u.full_name as user_name,
			t.id as txn_id, t.memo as txn_memo, t.amount_cents::float8 as amount_cents
		from activities a
		left join orgs o on o.id = a.org_id
		left join users u on u.id = a.user_id
		left join transactions t on t.id = a.txn_id
		where (o.id is null or not o.stale) and ${kindWhere} and ${beforeWhere}
		order by a.created_at desc, a.id desc
		limit ${PER_PAGE + 1}
	`;
	const page = rows.slice(0, PER_PAGE);
	const last = page.at(-1);
	return {
		rows: page,
		kind,
		next: rows.length > PER_PAGE && last ? `${last.created_at.toISOString()}_${last.id}` : null,
		paged: before !== null
	};
};

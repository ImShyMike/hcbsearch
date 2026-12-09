// The activity feed: what's happening in public organizations, newest first.
import { sql } from './db';
import { ACTIVITY_GROUPS, type ActivityGroup } from '../activity';

export interface FeedRow {
	id: string;
	key: string;
	created_at: Date;
	org_slug: string | null;
	org_name: string | null;
	user_id: string | null;
	user_name: string | null;
	user_photo: string | null;
	txn_id: string | null;
	txn_memo: string | null;
	amount_cents: number | null;
}

export interface FeedCursor {
	at: Date;
	id: string;
}

/** "2026-12-06T20:39:18.000Z_act_xyz" → the time and id to page from. */
export function parseCursor(s: string | null): FeedCursor | null {
	const m = s ? /^(.+)_(act_[A-Za-z0-9]+)$/.exec(s) : null;
	if (!m) return null;
	const at = new Date(m[1]);
	return Number.isNaN(at.getTime()) ? null : { at, id: m[2] };
}

export const cursorOf = (row: FeedRow) => `${row.created_at.toISOString()}_${row.id}`;

/** Feed rows, as `a` with its org as `o`: add the where. */
export const feedSelect = sql`
	select a.id, a.key, a.created_at, o.slug as org_slug, o.name as org_name,
		a.user_id, u.full_name as user_name, u.photo as user_photo,
		t.id as txn_id, t.memo as txn_memo, t.amount_cents::float8 as amount_cents
	from activities a
	left join orgs o on o.id = a.org_id
	left join users u on u.id = a.user_id
	left join transactions t on t.id = a.txn_id
`;

/** Events of orgs that are still public, and events with no org. */
export const feedVisible = sql`(o.id is null or not o.stale)`;

/** The kinds of event in a group, as SQL on `a`. */
export const kindIs = (kind: ActivityGroup) =>
	sql`(${ACTIVITY_GROUPS[kind].prefixes.map((p) => sql`a.key like ${p.replace(/_/g, '\\_') + '%'}`).reduce((x, y) => sql`${x} or ${y}`)})`;

export async function feedRows({ kind = null, before = null, limit }: { kind?: ActivityGroup | null; before?: FeedCursor | null; limit: number }) {
	const kindWhere = kind ? kindIs(kind) : sql`true`;
	const beforeWhere = before ? sql`(a.created_at, a.id) < (${before.at}, ${before.id})` : sql`true`;

	const rows = await sql<FeedRow[]>`
		${feedSelect} where ${feedVisible} and ${kindWhere} and ${beforeWhere}
		order by a.created_at desc, a.id desc
		limit ${limit}
	`;
	return [...rows];
}

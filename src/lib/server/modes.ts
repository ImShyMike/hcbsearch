// Searches for the non-transaction modes: plain text on names, 50 a page.
// Organizations also take category: and country: filters.
import { sql } from './db';
import type { SearchMode } from '../search/modes';
import { orgFilters } from '../search/query';

const PAGE_SIZE = 50;

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

export interface OrgHit {
	slug: string;
	name: string;
	category: string | null;
	country: string | null;
	balance: number | null;
	txns: number | null;
}

export interface UserHit {
	id: string;
	name: string | null;
	orgs: string[];
	org_count: number;
	txns: number;
	spent: number;
}

export interface CardHit {
	id: string;
	name: string | null;
	type: string | null;
	status: string | null;
	user_id: string | null;
	user_name: string | null;
	org_slug: string;
	org_name: string;
	issued_at: Date | null;
	spent: number;
}

export interface GrantHit {
	id: string;
	purpose: string | null;
	recipient: string | null;
	status: string | null;
	amount: number;
	balance: number;
	created_at: Date;
	org_slug: string;
	org_name: string;
}

type Hits =
	| { mode: 'orgs'; rows: OrgHit[] }
	| { mode: 'users'; rows: UserHit[] }
	| { mode: 'cards'; rows: CardHit[] }
	| { mode: 'grants'; rows: GrantHit[] };

export type ModeResult = Hits & { q: string; page: number; total: number; pages: number };

async function orgs(query: string, offset: number, limit = PAGE_SIZE) {
	const { text: q, filters } = orgFilters(query);
	let match = q
		? sql`(o.name ilike ${like(q)} or o.slug ilike ${like(q)} or o.description ilike ${like(q)})`
		: sql`true`;
	for (const f of filters) {
		const none = ['none', 'unknown'].includes(f.value.toLowerCase());
		const column = f.key === 'category' ? sql`o.category` : sql`o.country`;
		match = none
			? sql`${match} and ${column} is null`
			: f.key === 'category'
				? sql`${match} and o.category = ${f.value.toLowerCase().replace(/[\s-]+/g, '_')}`
				: sql`${match} and o.country ilike ${f.value.replace(/[\\%_]/g, (c) => '\\' + c)}`;
	}
	const where = sql`not o.stale and not coalesce(o.demo_mode, false) and ${match}`;
	// Exact names first, then name matches over description-only ones, then the biggest.
	const rank = q
		? sql`(o.slug = ${q.toLowerCase()} or lower(o.name) = ${q.toLowerCase()}) desc, (o.name ilike ${like(q)}) desc,`
		: sql``;
	const [rows, [{ total }]] = await Promise.all([
		sql<OrgHit[]>`
			select o.slug, o.name, o.category, o.country, o.balance_cents::float8 as balance, o.txn_total as txns
			from orgs o where ${where}
			order by ${rank} o.balance_cents desc nulls last, o.name
			limit ${limit} offset ${offset}
		`,
		sql<{ total: number }[]>`select count(*)::int as total from orgs o where ${where}`
	]);
	return { mode: 'orgs' as const, rows: [...rows], total };
}

async function users(q: string, offset: number, limit = PAGE_SIZE) {
	const match = q ? sql`u.full_name ilike ${like(q)}` : sql`true`;
	// Stats come from one pass over the user's transactions; with no query
	// that's every user, so the busiest come first either way.
	const [rows, [{ total }]] = await Promise.all([
		sql<UserHit[]>`
			with s as (
				select t.user_id, count(*)::int as txns, coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as spent
				from transactions t join users u on u.id = t.user_id
				where ${match} and t.deleted_at is null and not t.ledger_dup
				group by t.user_id
			)
			select u.id, u.full_name as name, coalesce(s.txns, 0) as txns, coalesce(s.spent, 0) as spent,
				coalesce(m.orgs, '{}') as orgs, coalesce(m.org_count, 0) as org_count
			from users u
			left join s on s.user_id = u.id
			left join lateral (
				select (array_agg(o.name order by o.name))[1:3] as orgs, count(*)::int as org_count
				from org_members om join orgs o on o.id = om.org_id
				where om.user_id = u.id and not o.stale
			) m on true
			where ${match}
			order by ${q ? sql`(lower(u.full_name) = ${q.toLowerCase()}) desc,` : sql``} s.txns desc nulls last, u.full_name
			limit ${limit} offset ${offset}
		`,
		sql<{ total: number }[]>`select count(*)::int as total from users u where ${match}`
	]);
	return { mode: 'users' as const, rows: [...rows], total };
}

async function cards(q: string, offset: number, limit = PAGE_SIZE) {
	const match = q ? sql`(c.name ilike ${like(q)} or c.user_name ilike ${like(q)})` : sql`true`;
	const where = sql`c.kind = 'card' and c.deleted_at is null and not o.stale and ${match}`;
	const [rows, [{ total }]] = await Promise.all([
		sql<CardHit[]>`
			select c.id, c.name, c.raw ->> 'type' as type, c.status, c.user_id, c.user_name,
				o.slug as org_slug, o.name as org_name, c.happened_at as issued_at, coalesce(s.spent, 0)::float8 as spent
			from objects c join orgs o on o.id = c.org_id
			left join lateral (
				select -sum(t.amount_cents) as spent from transactions t
				where t.card_id = c.id and t.deleted_at is null and not t.ledger_dup
			) s on true
			where ${where}
			order by c.happened_at desc nulls last, c.id
			limit ${limit} offset ${offset}
		`,
		sql<{ total: number }[]>`select count(*)::int as total from objects c join orgs o on o.id = c.org_id where ${where}`
	]);
	return { mode: 'cards' as const, rows: [...rows], total };
}

async function grants(q: string, offset: number, limit = PAGE_SIZE) {
	const match = q
		? sql`(g.recipient ilike ${like(q)} or g.purpose ilike ${like(q)} or lower(split_part(g.status, ' ', 1)) = ${q.toLowerCase()})`
		: sql`true`;
	const where = sql`not o.stale and ${match}`;
	const [rows, [{ total }]] = await Promise.all([
		sql<GrantHit[]>`
			select g.id, g.purpose, g.recipient, g.status, g.amount_cents::float8 as amount, g.balance_cents::float8 as balance,
				g.created_at, o.slug as org_slug, o.name as org_name
			from card_grants g join orgs o on o.id = g.org_id
			where ${where}
			order by g.created_at desc, g.id
			limit ${limit} offset ${offset}
		`,
		sql<{ total: number }[]>`select count(*)::int as total from card_grants g join orgs o on o.id = g.org_id where ${where}`
	]);
	return { mode: 'grants' as const, rows: [...rows], total };
}

export async function searchMode(mode: Exclude<SearchMode, 'transactions'>, q: string, page: number, size = PAGE_SIZE): Promise<ModeResult> {
	const query = q.trim();
	const offset = (page - 1) * size;
	const hits =
		mode === 'orgs'
			? await orgs(query, offset, size)
			: mode === 'users'
				? await users(query, offset, size)
				: mode === 'cards'
					? await cards(query, offset, size)
					: await grants(query, offset, size);
	return { ...hits, q, page, pages: Math.max(1, Math.ceil(hits.total / size)) };
}

export interface Preview {
	orgs: OrgHit[];
	users: UserHit[];
	counts: Record<Exclude<SearchMode, 'transactions'>, number>;
}

/** The best few organizations and people for a plain-text search, and how many of each kind match. */
export async function preview(q: string, take = 4): Promise<Preview> {
	const query = q.trim();
	const [o, u, c, g] = await Promise.all([orgs(query, 0, take), users(query, 0, take), cards(query, 0, 0), grants(query, 0, 0)]);
	return { orgs: o.rows, users: u.rows, counts: { orgs: o.total, users: u.total, cards: c.total, grants: g.total } };
}

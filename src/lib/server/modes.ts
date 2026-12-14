// Searches for the non-transaction modes: plain text on names plus each mode's filters, 50 a page.
import type { Fragment } from 'postgres';
import { sql } from './db';
import type { SearchMode } from '../search/modes';
import { modeFilters, type AmountRange, type ModeFilter, type OtherMode } from '../search/query';
import { searchRecords, type RecordHit } from './record-hits';
import { creatorOfO } from './orgs';
import { feedSelect, feedVisible, kindIs, type FeedRow } from './feed';
import type { ActivityGroup } from '../activity';

const PAGE_SIZE = 50;

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

export interface OrgHit {
	slug: string;
	name: string;
	logo: string | null;
	category: string | null;
	country: string | null;
	balance: number | null;
	txns: number | null;
	frozen: boolean;
	listed: boolean;
	demo: boolean;
	/** Not public on HCB, so only known by name from its transfers: its page is /private/<slug>. */
	private: boolean;
}

export interface UserHit {
	id: string;
	name: string | null;
	photo: string | null;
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
	user_photo: string | null;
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
	| { mode: 'grants'; rows: GrantHit[] }
	| { mode: 'records'; rows: RecordHit[] }
	| { mode: 'activity'; rows: FeedRow[] };

export type ModeResult = Hits & { q: string; page: number; total: number; pages: number; errors: string[] };

const inRange = (column: Fragment, r: AmountRange) =>
	r.min !== null && r.max !== null
		? sql`${column} between ${r.min} and ${r.max}`
		: r.min !== null
			? sql`${column} >= ${r.min}`
			: sql`${column} <= ${r.max}`;

// Repeating one of these matches any of the values, like status:active status:frozen.
const ANY_OF = new Set(['category', 'country', 'continent', 'status', 'type', 'org', 'user', 'kind', 'creator', 'parent']);

/** All the filters together. A left out (-key:) filter also keeps rows with nothing there. */
function combine(filters: ModeFilter[], cond: (f: ModeFilter) => Fragment): Fragment {
	let where = sql`true`;
	const anyOf = new Map<string, Fragment[]>();
	for (const f of filters) {
		const c = cond(f);
		if (f.neg) where = sql`${where} and not coalesce(${c}, false)`;
		else if (ANY_OF.has(f.key)) anyOf.set(f.key, [...(anyOf.get(f.key) ?? []), c]);
		else where = sql`${where} and ${c}`;
	}
	for (const cs of anyOf.values()) where = sql`${where} and (${cs.reduce((a, c) => sql`${a} or ${c}`)})`;
	return where;
}

function orgFilter(f: ModeFilter): Fragment {
	const v = f.value.toLowerCase();
	switch (f.key) {
		case 'is':
			// Public orgs are never private ones: those come from private_orgs instead.
			if (v === 'frozen') return sql`coalesce(o.frozen, false)`;
			if (v === 'demo') return sql`coalesce(o.demo_mode, false)`;
			return v === 'private' ? sql`false` : sql`not o.listed`;
		case 'category':
			return ['none', 'unknown'].includes(v) ? sql`o.category is null` : sql`o.category = ${v.replace(/[\s-]+/g, '_')}`;
		case 'country':
			return ['none', 'unknown'].includes(v) ? sql`o.country is null` : sql`o.country ilike ${f.value.replace(/[\\%_]/g, (c) => '\\' + c)}`;
		case 'continent':
			return ['none', 'unknown'].includes(v) ? sql`o.continent is null` : sql`o.continent ilike ${f.value.replace(/[\\%_]/g, (c) => '\\' + c)}`;
		case 'balance':
			return inRange(sql`o.balance_cents`, f.range!);
		case 'raised':
			return inRange(sql`o.total_raised_cents`, f.range!);
		case 'parent':
			if (['none', 'unknown'].includes(v)) return sql`o.id not in (select p.id from org_parents p)`;
			return sql`o.id in (select p.id from org_parents p join orgs x on x.id = p.parent_id where ${orgIs(f.value)})`;
		case 'creator': {
			const named = () =>
				v.startsWith('usr_') ? sql`u.id = ${f.value}` : f.exact ? sql`lower(u.full_name) = ${v}` : sql`u.full_name ilike ${like(v)}`;
			// Only orgs the person sent any invite to can be theirs, so their creators are the only ones worked out.
			// offset 0 keeps Postgres from working out every org's creator first.
			return sql`o.id in (
				select o.id from (
					select distinct a.org_id from activities a join users u on u.id = a.user_id
					where a.key = 'organizer_position_invite.create' and ${named()}
					offset 0
				) c
				join orgs o on o.id = c.org_id
				join users u on u.id = ${creatorOfO()}
				where ${named()}
			)`;
		}
		default:
			return inRange(sql`o.txn_total`, f.range!);
	}
}

/** What an org search's is:private filters ask for: only private orgs, none, and whether other filters are set. */
export function privateFilters(filters: ModeFilter[]) {
	const priv = filters.filter((f) => f.key === 'is' && f.value.toLowerCase() === 'private');
	return { only: priv.some((f) => !f.neg), none: priv.some((f) => f.neg), others: filters.length > priv.length };
}

/** Orgs an org search can find: demo accounts stay out unless it asks for them with is:demo. */
export function searchableOrgs(filters: ModeFilter[]) {
	const demo = filters.some((f) => f.key === 'is' && f.value.toLowerCase() === 'demo' && !f.neg);
	return demo ? sql`not o.stale` : sql`not o.stale and not coalesce(o.demo_mode, false)`;
}

/** The org search's filters as SQL on `o`, for the search_orgs tool too. */
export const orgFilters = (filters: ModeFilter[]) => combine(filters, orgFilter);

async function orgs(q: string, filters: ModeFilter[], offset: number, limit = PAGE_SIZE) {
	const match = q
		? sql`(o.name ilike ${like(q)} or o.slug ilike ${like(q)} or o.description ilike ${like(q)})`
		: sql`true`;
	const where = sql`${searchableOrgs(filters)} and ${match} and ${orgFilters(filters)}`;
	// Private orgs (transparency mode off) have only a name: they turn up by name, or all of them with is:private,
	// and never with other filters, which they have nothing to match.
	const { only, none, others } = privateFilters(filters);
	const named = none || others ? sql`false` : q ? sql`p.name ilike ${like(q)}` : only ? sql`true` : sql`false`;
	// Exact names first, then name matches over description-only ones, then the biggest.
	const rank = q
		? sql`(h.slug = ${q.toLowerCase()} or lower(h.name) = ${q.toLowerCase()}) desc, (h.name ilike ${like(q)}) desc,`
		: sql``;
	const [rows, [{ total }]] = await Promise.all([
		sql<OrgHit[]>`
			select h.slug, h.name, h.logo, h.category, h.country, h.balance, h.txns, h.frozen, h.listed, h.demo, h.private from (
				select o.slug, o.name, o.logo, o.category, o.country, o.balance_cents::float8 as balance, o.txn_total as txns,
					coalesce(o.frozen, false) as frozen, o.listed, coalesce(o.demo_mode, false) as demo, false as private
				from orgs o where ${where}
				union all
				select p.slug, p.name, null, null, null, null, p.transfers, false, true, false, true
				from private_orgs p where ${named}
			) h
			order by ${rank} h.balance desc nulls last, h.txns desc nulls last, h.name
			limit ${limit} offset ${offset}
		`,
		sql<{ total: number }[]>`
			select ((select count(*) from orgs o where ${where}) + (select count(*) from private_orgs p where ${named}))::int as total
		`
	]);
	return { mode: 'orgs' as const, rows: [...rows], total };
}

/** An org by `org_` ID, exact slug, or else name, as `x`. Like the transaction search's org: filter. */
const orgIs = (v: string) =>
	v.startsWith('org_')
		? sql`x.id = ${v}`
		: sql`(x.slug = ${v.toLowerCase()} or (not exists (select 1 from orgs y where y.slug = ${v.toLowerCase()}) and x.name ilike ${like(v)}))`;

/** People on an org's team or with transactions there. */
const userFilter = (f: ModeFilter) => sql`u.id in (
	select om.user_id from org_members om join orgs x on x.id = om.org_id where ${orgIs(f.value)}
	union
	select t.user_id from transactions t join orgs x on x.id = t.org_id where ${orgIs(f.value)} and t.user_id is not null
)`;

/**
 * People by name. With no name, everyone only when the search was empty, and one org's people with org:.
 * A search that is all other filters shows nobody, so it can't list or rank everyone.
 */
async function users(q: string, filters: ModeFilter[], offset: number, limit = PAGE_SIZE, everyone = !q) {
	const scoped = filters.some((f) => f.key === 'org' && !f.neg);
	const named = q ? sql`u.full_name ilike ${like(q)}` : everyone || scoped ? sql`true` : sql`false`;
	const match = sql`${named} and ${combine(filters, userFilter)}`;
	// Stats come from one pass over the user's transactions; with no query
	// that's every user, so the busiest come first either way.
	const [rows, [{ total }]] = await Promise.all([
		sql<UserHit[]>`
			with s as (
				select t.user_id, count(*)::int as txns, coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as spent
				from transactions t join users u on u.id = t.user_id
				where ${match} and t.deleted_at is null and not t.ledger_dup and not t.never_settled
				group by t.user_id
			)
			select u.id, u.full_name as name, u.photo, coalesce(s.txns, 0) as txns, coalesce(s.spent, 0) as spent,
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

async function cards(q: string, filters: ModeFilter[], offset: number, limit = PAGE_SIZE) {
	const match = q ? sql`(c.name ilike ${like(q)} or c.user_name ilike ${like(q)})` : sql`true`;
	const filter = combine(filters, (f) =>
		f.key === 'status' ? sql`lower(c.status) = ${f.value.toLowerCase()}` : sql`lower(c.raw ->> 'type') = ${f.value.toLowerCase()}`
	);
	const where = sql`c.kind = 'card' and c.deleted_at is null and not o.stale and ${match} and ${filter}`;
	const [rows, [{ total }]] = await Promise.all([
		sql<CardHit[]>`
			select c.id, c.name, c.raw ->> 'type' as type, c.status, c.user_id, c.user_name, u.photo as user_photo,
				o.slug as org_slug, o.name as org_name, c.happened_at as issued_at, coalesce(s.spent, 0)::float8 as spent
			from objects c join orgs o on o.id = c.org_id
			left join users u on u.id = c.user_id
			left join lateral (
				select -sum(t.amount_cents) as spent from transactions t
				where t.card_id = c.id and t.deleted_at is null and not t.ledger_dup and not t.never_settled
			) s on true
			where ${where}
			order by c.happened_at desc nulls last, c.id
			limit ${limit} offset ${offset}
		`,
		sql<{ total: number }[]>`select count(*)::int as total from objects c join orgs o on o.id = c.org_id where ${where}`
	]);
	return { mode: 'cards' as const, rows: [...rows], total };
}

async function grants(q: string, filters: ModeFilter[], offset: number, limit = PAGE_SIZE) {
	const match = q
		? sql`(g.recipient ilike ${like(q)} or g.purpose ilike ${like(q)} or lower(split_part(g.status, ' ', 1)) = ${q.toLowerCase()})`
		: sql`true`;
	const filter = combine(filters, (f) =>
		f.key === 'status' ? sql`lower(split_part(g.status, ' ', 1)) = ${f.value.toLowerCase()}` : inRange(sql`g.amount_cents`, f.range!)
	);
	const where = sql`not o.stale and ${match} and ${filter}`;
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

async function records(q: string, filters: ModeFilter[], offset: number, limit = PAGE_SIZE) {
	return { mode: 'records' as const, ...(await searchRecords(q, filters, offset, limit)) };
}

/** An activity filter as SQL on `a`. Names become lists of IDs first, so the indexes on activities get used. */
function activityFilter(f: ModeFilter): Fragment {
	const v = f.value;
	switch (f.key) {
		case 'org':
			return v.startsWith('org_') ? sql`a.org_id = ${v}` : sql`a.org_id = any(array(select x.id from orgs x where ${orgIs(v)}))`;
		case 'user':
			if (v.startsWith('usr_')) return sql`a.user_id = ${v}`;
			return sql`a.user_id = any(array(select u.id from users u where ${
				f.exact ? sql`lower(u.full_name) = ${v.toLowerCase()}` : sql`u.full_name ilike ${like(v)}`
			}))`;
		case 'kind':
			return kindIs(v.toLowerCase() as ActivityGroup);
		case 'after':
			return sql`a.created_at >= ${f.dates!.start}::date`;
		case 'before':
			return sql`a.created_at < ${f.dates!.end}::date + 1`;
		default:
			return sql`a.created_at >= ${f.dates!.start}::date and a.created_at < ${f.dates!.end}::date + 1`;
	}
}

/** HCB's activity feed. Events have no text of their own, so words match the person or the organization. */
async function activity(q: string, filters: ModeFilter[], offset: number, limit = PAGE_SIZE) {
	let where = sql`${feedVisible} and ${combine(filters, activityFilter)}`;
	for (const w of q.split(/\s+/).filter(Boolean)) {
		where = sql`${where} and (
			a.user_id = any(array(select u.id from users u where u.full_name ilike ${like(w)}))
			or a.org_id = any(array(select x.id from orgs x where x.name ilike ${like(w)} or x.slug = ${w.toLowerCase()}))
		)`;
	}
	const [rows, [{ total }]] = await Promise.all([
		sql<FeedRow[]>`${feedSelect} where ${where} order by a.created_at desc, a.id desc limit ${limit} offset ${offset}`,
		sql<{ total: number }[]>`select count(*)::int as total from activities a left join orgs o on o.id = a.org_id where ${where}`
	]);
	return { mode: 'activity' as const, rows: [...rows], total };
}

/** Runs one mode's search. Filters with errors are left out, and the errors come back with the rows. */
async function run(mode: OtherMode, q: string, offset: number, limit: number) {
	const { text, filters, errors } = modeFilters(mode, q);
	const hits = await (() => {
		switch (mode) {
			case 'orgs':
				return orgs(text, filters, offset, limit);
			case 'users':
				return users(text, filters, offset, limit, !q.trim());
			case 'cards':
				return cards(text, filters, offset, limit);
			case 'grants':
				return grants(text, filters, offset, limit);
			case 'records':
				return records(text, filters, offset, limit);
			case 'activity':
				return activity(text, filters, offset, limit);
		}
	})();
	return { ...hits, errors };
}

export async function searchMode(mode: OtherMode, q: string, page: number, size = PAGE_SIZE): Promise<ModeResult> {
	const hits = await run(mode, q, (page - 1) * size, size);
	return { ...hits, q, page, pages: Math.max(1, Math.ceil(hits.total / size)) };
}

export interface Preview {
	orgs: OrgHit[];
	users: UserHit[];
	/** Activity has no count here: words that match many organizations take too long to count on every search. */
	counts: Record<Exclude<SearchMode, 'transactions' | 'activity'>, number> & { activity: null };
}

/** The best few organizations and people for a plain-text search, and how many of each kind match. */
export async function preview(q: string, take = 4): Promise<Preview> {
	// Names only: a search that is all filters has no names to show.
	const words = modeFilters('users', q).text;
	if (!words) return { orgs: [], users: [], counts: { orgs: 0, users: 0, cards: 0, grants: 0, records: 0, activity: null } };
	const [o, u, c, g, r] = await Promise.all([
		orgs(words, [], 0, take),
		users(words, [], 0, take),
		cards(words, [], 0, 0),
		grants(words, [], 0, 0),
		records(words, [], 0, 0)
	]);
	return { orgs: o.rows, users: u.rows, counts: { orgs: o.total, users: u.total, cards: c.total, grants: g.total, records: r.total, activity: null } };
}

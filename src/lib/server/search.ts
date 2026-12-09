import type { Fragment } from 'postgres';
import { sql } from './db';
import { parseAmount, parseDateRange, parseQuery, statusKey, type Filter, type FilterKey, type ParsedQuery } from '../search/query';
import { merchantKey } from '../merchant-name';

export const PAGE_SIZE = 50;

export const SORTS = {
	date: sql`t.date`,
	amount: sql`abs(t.amount_cents)`,
	org: sql`o.name`,
	user: sql`t.user_name`,
	memo: sql`t.memo`
} as const;
export type SortKey = keyof typeof SORTS;
export const isSortKey = (s: string | null): s is SortKey => s !== null && s in SORTS;

// Positive filters with these keys are OR'd together (`type:donation type:invoice`).
// Everything else is AND'd.
// HCB marks monthly donations on its donation records, not on the transaction.
export const RECURRING = sql`exists (select 1 from objects d where d.txn_id = t.id and d.kind = 'donation' and (d.raw->>'recurring')::boolean)`;

export const OR_KEYS: FilterKey[] = ['org', 'user', 'type', 'status', 'to', 'from', 'tag', 'category', 'grant', 'grant-status', 'card', 'memo', 'merchant', 'sponsor'];

/** A card grant's swipes plus the ledger rows that funded it and returned the rest. */
export const grantScope = (id: string) =>
	sql`(t.card_grant_id = ${id} or t.id = (select g.funding_txn_id from card_grants g where g.id = ${id}) or t.id = (select g.return_txn_id from card_grants g where g.id = ${id}))`;

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

function filterCondition(f: Filter): Fragment {
	const v = f.value;
	switch (f.key) {
		case 'memo':
			return sql`t.memo ilike ${like(v)}`;
		case 'merchant':
			// Card transactions at the merchant, under any of its spellings.
			return sql`t.type = 'card_charge' and t.merchant_key = ${merchantKey(v) ?? ''}`;
		case 'sponsor':
			// Paid invoices, by the sponsor's ID or its exact name.
			return v.startsWith('spr_')
				? sql`t.id in (select d.txn_id from objects d where d.kind = 'invoice' and d.raw->'sponsor'->>'id' = ${v})`
				: sql`t.type = 'invoice' and lower(trim(t.donor)) = ${v.trim().toLowerCase()}`;
		case 'user':
			if (v.startsWith('usr_')) return sql`t.user_id = ${v}`;
			return f.exact ? sql`lower(t.user_name) = ${v.toLowerCase()}` : sql`t.user_name ilike ${like(v)}`;
		case 'to':
			return f.exact ? sql`lower(t.beneficiary) = ${v.toLowerCase()}` : sql`t.beneficiary ilike ${like(v)}`;
		case 'from':
			return f.exact ? sql`lower(t.donor) = ${v.toLowerCase()}` : sql`t.donor ilike ${like(v)}`;
		case 'org':
			if (v.startsWith('org_')) return sql`t.org_id = ${v}`;
			// An exact slug wins; otherwise match on the org's name.
			return sql`(o.slug = ${v.toLowerCase()} or (
				not exists (select 1 from orgs x where x.slug = ${v.toLowerCase()}) and o.name ilike ${like(v)}
			))`;
		case 'type':
			return ['unknown', 'none', 'other'].includes(v.toLowerCase())
				? sql`t.type is null`
				: sql`t.type = ${v.toLowerCase()}`;
		case 'status':
			return sql`t.status = ${statusKey(v)}`;
		case 'tag':
			return f.exact
				? sql`exists (select 1 from unnest(t.tags) tag where lower(tag) = ${v.toLowerCase()})`
				: sql`exists (select 1 from unnest(t.tags) tag where tag ilike ${like(v)})`;
		case 'category':
			return sql`(t.category_slug = ${v.toLowerCase()} or t.category_label ilike ${like(v)})`;
		case 'grant':
			return grantScope(v);
		case 'card':
			return sql`t.card_id = ${v}`;
		case 'grant-status': {
			// Swipes and funding rows of grants with that status, matched on its first word.
			const grants = sql`select g.id, g.funding_txn_id from card_grants g where lower(split_part(g.status, ' ', 1)) = ${v.toLowerCase()}`;
			return sql`(t.card_grant_id in (select id from (${grants}) x) or t.id in (select funding_txn_id from (${grants}) y))`;
		}
		case 'amount': {
			const r = parseAmount(v)!;
			const parts: Fragment[] = [];
			if (r.min !== null) parts.push(sql`abs(t.amount_cents) >= ${r.min}`);
			if (r.max !== null) parts.push(sql`abs(t.amount_cents) <= ${r.max}`);
			return and(parts);
		}
		case 'after':
			return sql`t.date >= ${parseDateRange(v)!.start}::date`;
		case 'before':
			return sql`t.date <= ${parseDateRange(v)!.end}::date`;
		case 'on': {
			const r = parseDateRange(v)!;
			return sql`t.date between ${r.start}::date and ${r.end}::date`;
		}
		case 'is':
			switch (v.toLowerCase()) {
				case 'pending':
					return sql`t.pending`;
				case 'settled':
					return sql`not t.pending`;
				case 'income':
					return sql`t.amount_cents > 0`;
				case 'anonymous':
					return sql`t.anonymous`;
				case 'deleted':
					return sql`t.deleted_at is not null`;
				case 'recurring':
					return sql`t.type = 'donation' and ${RECURRING}`;
				case 'missing-receipt':
					return sql`t.receipts_missing`;
				case 'feed':
					return sql`t.source = 'feed'`;
				case 'never-settled':
					return sql`t.never_settled`;
				case 'private':
					// The transfers a private org's page lists: named in the memo, and not shown as public by HCB.
					return sql`t.other_slug in (select slug from private_orgs) and (t.transfer_lookup is null or t.transfer_lookup = 'private')`;
				case 'canceled':
					// Both halves of a canceled card grant: the row that funded it and the transfer that sent the rest back.
					return sql`(t.id in (select funding_txn_id from card_grants where return_txn_id is not null and funding_txn_id is not null)
						or t.id in (select return_txn_id from card_grants where return_txn_id is not null))`;
				default:
					return sql`t.amount_cents < 0`;
			}
		case 'has':
			if (v.toLowerCase().startsWith('receipt')) return sql`t.receipt_count > 0`;
			if (v.toLowerCase().startsWith('comment')) return sql`t.comment_count > 0`;
			return sql`cardinality(t.tags) > 0`;
	}
}

function and(parts: Fragment[]): Fragment {
	if (!parts.length) return sql`true`;
	return parts.reduce((acc, p) => sql`${acc} and ${p}`);
}

function or(parts: Fragment[]): Fragment {
	return parts.reduce((acc, p) => sql`${acc} or ${p}`);
}

export function buildWhere(q: ParsedQuery, scope: Fragment[] = []): Fragment {
	const parts: Fragment[] = [...scope];

	// Rows HCB removed stay hidden unless the query asks for is:deleted.
	const wantsDeleted = q.filters.some((f) => f.key === 'is' && f.value.toLowerCase() === 'deleted' && !f.neg);
	if (!wantsDeleted) parts.push(sql`t.deleted_at is null`);
	// Feed copies of swipes that are already on a ledger.
	parts.push(sql`not t.ledger_dup`);
	// Card charges that never settled stay hidden unless the query asks for is:never-settled.
	const wantsUnsettled = q.filters.some((f) => f.key === 'is' && f.value.toLowerCase() === 'never-settled' && !f.neg);
	if (!wantsUnsettled) parts.push(sql`not t.never_settled`);

	for (const term of q.terms) {
		const p = like(term.text);
		// The org half as a list of ids, so both halves can use an index: "o.name ilike" there reads every transaction.
		const cond = sql`(t.search_text ilike ${p} or t.org_id = any(array(select x.id from orgs x where x.name ilike ${p})))`;
		parts.push(term.neg ? sql`not ${cond}` : cond);
	}

	const grouped = new Map<FilterKey, Fragment[]>();
	for (const f of q.filters) {
		const cond = sql`(${filterCondition(f)})`;
		if (f.neg) {
			parts.push(sql`not coalesce(${cond}, false)`);
		} else if (OR_KEYS.includes(f.key)) {
			grouped.set(f.key, [...(grouped.get(f.key) ?? []), cond]);
		} else {
			parts.push(cond);
		}
	}
	for (const conds of grouped.values()) parts.push(sql`(${or(conds)})`);

	return and(parts);
}

export interface SearchParams {
	q: string;
	sort: SortKey;
	dir: 'asc' | 'desc';
	page: number;
	/** Rows a page, when not PAGE_SIZE. */
	size?: number;
}

export function readParams(url: URL): SearchParams {
	const sort = url.searchParams.get('sort');
	const page = Number(url.searchParams.get('page') ?? 1);
	return {
		q: url.searchParams.get('q') ?? '',
		sort: isSortKey(sort) ? sort : 'date',
		dir: url.searchParams.get('dir') === 'asc' ? 'asc' : 'desc',
		page: Number.isInteger(page) && page > 0 ? Math.min(page, 1000) : 1
	};
}

export interface ResultRow {
	id: string;
	date: string | null;
	amount_cents: number;
	memo: string | null;
	type: string | null;
	status: string | null;
	pending: boolean;
	user_id: string | null;
	user_name: string | null;
	user_photo: string | null;
	beneficiary: string | null;
	donor: string | null;
	tags: string[];
	category_slug: string | null;
	category_label: string | null;
	receipt_count: number;
	/** HCB asks for a receipt and has none. */
	receipts_missing: boolean;
	comment_count: number;
	deleted: boolean;
	feed: boolean;
	/** Funds or returns a card grant that was canceled. */
	canceled: boolean;
	/** A monthly donation. */
	recurring: boolean;
	occurred_at: Date | null;
	org_id: string;
	org_slug: string;
	org_name: string;
	org_logo: string | null;
}

export interface Facet {
	value: string;
	label: string;
	count: number;
	cents: number;
}

function orderBy(params: SearchParams) {
	const dir = params.dir === 'asc' ? sql`asc` : sql`desc`;
	// HCB's date first, then the best time we have to break ties within a day.
	return params.sort === 'date'
		? sql`t.date ${dir} nulls last, t.occurred_at ${dir} nulls last, t.id`
		: sql`${SORTS[params.sort]} ${dir} nulls last, t.date desc nulls last, t.occurred_at desc nulls last, t.id`;
}

/** The page of a search that a transaction is on, or null when the search leaves it out. */
export async function pageOf(params: SearchParams, scope: Fragment[], id: string) {
	const where = buildWhere(parseQuery(params.q), scope);
	const [row] = await sql<{ n: number }[]>`
		select n::int from (
			select t.id, row_number() over (order by ${orderBy(params)}) as n
			from transactions t join orgs o on o.id = t.org_id where ${where}
		) x where x.id = ${id}
	`;
	return row ? Math.ceil(row.n / (params.size ?? PAGE_SIZE)) : null;
}

const FROM = sql`transactions t join orgs o on o.id = t.org_id`;

/** A search's totals and the facets down its side. Statuses differ per type, so they're only listed once it picks a type. */
async function summarize(where: Fragment, typed: boolean) {
	const from = FROM;
	const [[totals], byOrg, byType, byUser, byMonth, byStatus] = await Promise.all([
		sql<{ count: number; feed: number; net: number; income: number; expense: number }[]>`
			select count(*)::int as count,
				(count(*) filter (where t.source = 'feed'))::int as feed,
				coalesce(sum(t.amount_cents), 0)::float8 as net,
				coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::float8 as income,
				coalesce(sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as expense
			from ${from} where ${where}
		`,
		sql<Facet[]>`
			select o.slug as value, o.name as label, count(*)::int as count, sum(t.amount_cents)::float8 as cents
			from ${from} where ${where}
			group by o.slug, o.name order by count(*) desc limit 8
		`,
		sql<Facet[]>`
			select coalesce(t.type, 'unknown') as value, coalesce(t.type, 'unknown') as label,
				count(*)::int as count, sum(t.amount_cents)::float8 as cents
			from ${from} where ${where}
			group by 1, 2 order by count(*) desc limit 15
		`,
		sql<Facet[]>`
			select t.user_id as value, max(t.user_name) as label, count(*)::int as count, sum(t.amount_cents)::float8 as cents
			from ${from} where ${where} and t.user_id is not null
			group by t.user_id order by count(*) desc limit 8
		`,
		sql<Facet[]>`
			select to_char(t.date, 'YYYY-MM') as value, to_char(t.date, 'Mon YYYY') as label,
				count(*)::int as count, sum(t.amount_cents)::float8 as cents
			from ${from} where ${where} and t.date is not null
			group by 1, 2 order by 1 desc limit 12
		`,
		typed
			? sql<Facet[]>`
				select t.status as value, t.status as label, count(*)::int as count, sum(t.amount_cents)::float8 as cents
				from ${from} where ${where} and t.status is not null
				group by 1, 2 order by count(*) desc limit 12
			`
			: []
	]);
	return { totals, facets: { org: [...byOrg], type: [...byType], status: [...byStatus], user: [...byUser], month: [...byMonth] } };
}

type Summary = Awaited<ReturnType<typeof summarize>>;

// Browsing everything adds up every transaction, the same for everyone, so it's kept for a few minutes.
// A stale one is served while a fresh one loads, so only the first visit after a restart waits.
const BROWSE_FRESH_FOR = 5 * 60_000;
let browse: { at: number; summary: Summary } | null = null;
let browseLoading: Promise<Summary> | null = null;

function loadBrowse(where: Fragment) {
	browseLoading ??= summarize(where, false)
		.then((summary) => {
			browse = { at: Date.now(), summary };
			return summary;
		})
		.finally(() => {
			browseLoading = null;
		});
	return browseLoading;
}

async function browseSummary(where: Fragment): Promise<Summary> {
	if (!browse) return loadBrowse(where);
	if (Date.now() - browse.at > BROWSE_FRESH_FOR) loadBrowse(where).catch((err) => console.error('browse totals:', err));
	return browse.summary;
}

export async function search(params: SearchParams, scope: Fragment[] = []) {
	const parsed = parseQuery(params.q);
	const size = params.size ?? PAGE_SIZE;
	const where = buildWhere(parsed, scope);
	const from = FROM;
	const order = orderBy(params);
	const typed = parsed.filters.some((f) => f.key === 'type' && !f.neg);
	const everything = !parsed.terms.length && !parsed.filters.length && !scope.length;

	const [rows, { totals, facets }] = await Promise.all([
		sql<ResultRow[]>`
			select t.id, t.date::text, t.amount_cents::float8 as amount_cents, t.memo, t.type, t.status, t.pending, t.user_id, t.user_name,
				(select u.photo from users u where u.id = t.user_id) as user_photo,
				t.beneficiary, t.donor, t.tags, t.category_slug, t.category_label, t.receipt_count, t.receipts_missing, t.comment_count,
				t.deleted_at is not null as deleted, t.source = 'feed' as feed,
				(t.type = 'card_grant' and exists (select 1 from card_grants g where g.funding_txn_id = t.id and g.return_txn_id is not null))
					or (t.type = 'transfer' and exists (select 1 from card_grants g where g.return_txn_id = t.id)) as canceled,
				t.type = 'donation' and ${RECURRING} as recurring,
				t.occurred_at, t.org_id, o.slug as org_slug, o.name as org_name, o.logo as org_logo
			from (
				select t.id as page_id from ${from} where ${where}
				order by ${order}
				limit ${size} offset ${(params.page - 1) * size}
			) p
			join transactions t on t.id = p.page_id join orgs o on o.id = t.org_id
			-- The page is picked first, so the flags above are looked up for its rows only, not worked out for every match.
			order by ${order}
		`,
		everything ? browseSummary(where) : summarize(where, typed)
	]);

	return {
		params,
		errors: parsed.errors,
		rows: [...rows],
		totals,
		pages: Math.max(1, Math.ceil(totals.count / size)),
		facets
	};
}

export type SearchResult = Awaited<ReturnType<typeof search>>;

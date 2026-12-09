// Values for the filter being typed in the search box, taken from the transactions the rest of
// the search finds, most common first.
import type { Fragment } from 'postgres';
import { sql } from './db.ts';
import { OR_KEYS, buildWhere } from './search.ts';
import { atMerchant } from './merchants.ts';
import { privateScope } from './private.ts';
import { parseQuery, statusKey, type FilterKey } from '../search/query.ts';

export interface FilterValue {
	value: string;
	label: string;
	count: number;
	/** What goes after the colon: the value, or a name when the filter takes names. */
	token: string;
}

interface Column {
	value: Fragment;
	label: Fragment;
	/** Statuses and types are words joined by _, so status:"manual sub" finds manual_submission_required. */
	word?: boolean;
	from?: Fragment;
}

const COLUMNS: Partial<Record<FilterKey, Column>> = {
	type: { value: sql`t.type`, label: sql`t.type`, word: true },
	status: { value: sql`t.status`, label: sql`t.status`, word: true },
	org: { value: sql`o.slug`, label: sql`o.name` },
	user: { value: sql`t.user_id`, label: sql`t.user_name` },
	// Names group however they're capitalized, like the quoted filters they turn into.
	tag: { value: sql`lower(tag)`, label: sql`tag`, from: sql`cross join unnest(t.tags) tag` },
	category: { value: sql`t.category_slug`, label: sql`t.category_label` },
	// Every spelling of a merchant shares a key, and merchant: matches on it.
	merchant: { value: sql`t.merchant_key`, label: sql`t.merchant` },
	to: { value: sql`lower(t.beneficiary)`, label: sql`t.beneficiary` },
	from: { value: sql`lower(t.donor)`, label: sql`t.donor` }
};

export const VALUE_KEYS = Object.keys(COLUMNS) as FilterKey[];

/** The rows a page's search box looks at, from that page's path: /org/hq, /user/usr_..., /card/crd_... */
async function pageScope(path: string): Promise<Fragment[] | null> {
	const url = new URL(path, 'http://x');
	const [kind, ...rest] = url.pathname.split('/').filter(Boolean);
	const id = decodeURIComponent(rest.join('/'));
	if (!kind) return [];
	if (!id) return null;
	switch (kind) {
		case 'org':
			return [sql`t.org_id = (select id from orgs where slug = ${id})`];
		case 'user':
			return [sql`t.user_id = ${id}`];
		case 'card':
			return [sql`t.card_id = ${id}`];
		case 'merchant':
			return [atMerchant(id, url.searchParams.has('exact'))];
		case 'private':
			return [privateScope(id)];
		default:
			return null;
	}
}

const like = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export async function filterValues(key: FilterKey, typed: string, query: string, path: string): Promise<FilterValue[] | null> {
	const col = COLUMNS[key];
	const scope = await pageScope(path);
	if (!col || !scope) return null;

	const parsed = parseQuery(query);
	const sameKey = parsed.filters.filter((f) => f.key === key);
	// Another value of an any-of filter widens the search, so list values from outside the ones picked.
	if (OR_KEYS.includes(key)) parsed.filters = parsed.filters.filter((f) => f.key !== key || f.neg);
	const taken = new Set(sameKey.map((f) => (col.word ? statusKey(f.value) : f.value.toLowerCase())));

	const p = col.word ? statusKey(typed) : typed.trim().toLowerCase();
	const match = p ? sql`and (lower(${col.label}) like ${'%' + like(p) + '%'} or lower(${col.value}) like ${'%' + like(p) + '%'})` : sql``;
	const rows = await sql<Omit<FilterValue, 'token'>[]>`
		select ${col.value} as value, coalesce(mode() within group (order by ${col.label}), ${col.value}) as label, count(*)::int as count
		from transactions t join orgs o on o.id = t.org_id ${col.from ?? sql``}
		where ${buildWhere(parsed, scope)} and ${col.value} is not null ${match}
		group by 1
		order by ${p ? sql`(lower(coalesce(mode() within group (order by ${col.label}), ${col.value})) like ${like(p) + '%'}) desc,` : sql``} 3 desc, 2
		limit 40
	`;
	let out = rows.filter((r) => !taken.has(col.word ? statusKey(r.value) : r.value.toLowerCase()) && !taken.has(r.label.toLowerCase()));
	// A memo used once is usually a note, not a merchant.
	if (key === 'merchant' && out.some((r) => r.count > 1)) out = out.filter((r) => r.count > 1);
	out = out.slice(0, 30);
	if (key === 'merchant') return out.map((r) => ({ ...r, token: r.label }));
	if (key === 'user') {
		// A picked name is quoted, so it matches that whole name: only a name two people share takes the ID instead.
		const names = out.map((r) => r.label);
		const shared = new Set(
			(
				await sql<{ name: string }[]>`
					select n as name from unnest(${names}::text[]) n
					where (select count(*) from users u where lower(u.full_name) = lower(n)) > 1
				`
			).map((r) => r.name)
		);
		return out.map((r) => ({ ...r, token: r.label === r.value || shared.has(r.label) ? r.value : r.label }));
	}
	if (key === 'to' || key === 'from' || key === 'tag') return out.map((r) => ({ ...r, token: r.label }));
	return out.map((r) => ({ ...r, token: r.value }));
}

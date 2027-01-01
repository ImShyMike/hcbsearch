// Finding things: everything at once, transactions with the search box syntax, orgs, people,
// card grants, merchants, and any HCB ID or link.
import * as z from 'zod';
import { sql } from '../db.ts';
import { search, type ResultRow, type SearchResult } from '../search.ts';
import { orgFilters, preview, privateFilters, searchableOrgs, searchMode, type CardHit, type GrantHit, type UserHit } from '../modes.ts';
import { modeFilters } from '../../search/query.ts';
import { merchants, type MerchantRow } from '../merchants.ts';
import { resolveId } from '../resolve.ts';
import { compact, day, merchantLink, Miss, orgArg, usd, type Kit } from './kit.ts';

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

export const SYNTAX = `Free words match the memo, person, recipient, donor or organization name. "quoted words" match a phrase.
Filters (key:value, quote values with spaces, put - in front to leave matches out):
- org:hq (slug, name or org_ ID), user:"zach latta" (name or usr_ ID), memo:uber
- merchant:jlcpcb (card transactions at a merchant, any spelling), sponsor:"jane street" (paid invoices from a sponsor)
- to:airtable (recipient of a payment or card grant), from:acme (donor, sponsor or sending org). In quotes, user:, to:, from: and tag: match the whole name: from:"acme" skips Acme Labs, from:acme doesn't
- type:card_charge, transfer, donation, invoice, ach_transfer, check, wire_transfer, wise_transfer, paypal_transfer, card_grant, reimbursed_expense, hcb_fee, bank_account...
- status:returned (or failed, refunded, reversed, voided, pending, in_transit, submitted...): HCB's status for transfers, checks, check deposits, donations, invoices and fees
- amount:50, amount:>50, amount:<10, amount:10..100 (dollars, sign ignored)
- after:2026-11-01, before:2026, on:2026-11 (inclusive; a year, month or day)
- is:pending, is:settled, is:income, is:expense, is:anonymous, is:recurring (monthly donations), is:missing-receipt, is:canceled (canceled card grants), is:feed (spending seen only in the activity feed, mostly card grant spending), is:grant-spending (spending from card grants), is:deleted (rows HCB removed, hidden otherwise), is:never-settled (card transactions still pending a month later that never reached a ledger or card grant, mostly declined; hidden otherwise), is:private (transfers with organizations that have transparency mode off)
- has:receipt, has:comments, has:tag, tag:food, category:shipping-postage (list_tags gives the ones in use)
- grant:<card grant ID>, grant-status:active (or invited, returned, expired, converted, frozen, fraudulent), card:crd_...
Repeating org, user, type, status, to, from, memo, merchant, sponsor, tag or category matches any of the values; everything else must all match.
Example: org:hq type:card_charge amount:>100 after:2026-01 -merchant:amazon`;

export function txnRow(k: Kit, r: ResultRow) {
	return compact({
		id: r.id,
		date: r.date,
		amount_usd: usd(r.amount_cents),
		memo: r.memo,
		type: r.type,
		status: r.status,
		org: r.org_slug,
		person: r.user_name,
		user_id: r.user_id,
		to: r.beneficiary,
		from: r.donor,
		tags: r.tags,
		category: r.category_label,
		pending: r.pending,
		receipts: r.receipt_count,
		comments: r.comment_count,
		recurring: r.recurring,
		canceled_grant: r.canceled,
		removed_by_hcb: r.deleted,
		feed_only: r.feed,
		url: k.link(`/txn/${r.id}`)
	});
}

export function txnResult(k: Kit, result: SearchResult) {
	const facet = (f: { value: string; label: string; count: number; cents: number }) => ({ value: f.value, label: f.label, count: f.count, net_usd: usd(f.cents) });
	return compact({
		query: result.params.q,
		query_errors: result.errors,
		total: result.totals.count,
		net_usd: usd(result.totals.net),
		in_usd: usd(result.totals.income),
		out_usd: usd(-result.totals.expense),
		page: result.params.page,
		pages: result.pages,
		rows: result.rows.map((r) => txnRow(k, r)),
		by_org: result.facets.org.map(facet),
		by_type: result.facets.type.map(facet),
		by_month: result.facets.month.map(facet),
		url: k.link(`/?q=${encodeURIComponent(result.params.q)}`)
	});
}

const userHit = (k: Kit, u: UserHit) => ({
	id: u.id,
	name: u.name,
	orgs: u.orgs,
	org_count: u.org_count,
	transactions: u.txns,
	spent_usd: usd(u.spent),
	url: k.link(`/user/${u.id}`)
});

const cardHit = (k: Kit, c: CardHit) =>
	compact({
		id: c.id,
		name: c.name,
		type: c.type,
		status: c.status,
		owner: c.user_name,
		owner_id: c.user_id,
		org: c.org_slug,
		issued_at: day(c.issued_at),
		spent_usd: usd(c.spent),
		url: k.link(`/card/${c.id}`)
	});

const grantHit = (k: Kit, g: GrantHit) =>
	compact({
		id: g.id,
		purpose: g.purpose,
		recipient: g.recipient,
		status: g.status,
		amount_usd: usd(g.amount),
		balance_usd: usd(g.balance),
		created_at: day(g.created_at),
		org: g.org_slug,
		url: k.link(`/grant/${g.id}`)
	});

export const merchantRow = (k: Kit, m: MerchantRow, exact = false) => ({
	name: m.name,
	swipes: m.swipes,
	spent_usd: usd(m.spent),
	orgs: m.orgs,
	last_swipe: m.last,
	url: merchantLink(k, m.name, exact)
});

/** The id from an HCB link or a link to a page here, or the input as it is. */
function idFromInput(raw: string): { path: string } | { ids: string[] } {
	const v = raw.trim();
	let url: URL;
	try {
		url = new URL(v);
	} catch {
		return { ids: [v] };
	}
	const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
	if (url.hostname !== 'hcb.hackclub.com') {
		// Already a page here.
		if (['org', 'user', 'txn', 'merchant', 'card', 'grant', 'private'].includes(parts[0]) && parts[1]) return { path: url.pathname };
		return { ids: parts.reverse() };
	}
	// HCB's transaction links are /hcb/<id without txn_>.
	if (parts[0] === 'hcb' && parts[1]) return { ids: [`txn_${parts[1]}`] };
	// Otherwise the most specific part first: /hq/donations/don_xyz → don_xyz, then hq.
	return { ids: [...parts].reverse() };
}

const kindOf = (path: string) =>
	path.startsWith('/org/')
		? 'organization'
		: path.startsWith('/user/')
			? 'person'
			: path.startsWith('/txn/')
				? 'transaction'
				: path.startsWith('/grant/')
					? 'card grant'
					: path.startsWith('/card/') || path.includes('card%3A')
						? 'card'
						: path.startsWith('/private/')
							? 'private organization'
							: 'page';

export function registerFind(k: Kit) {
	k.tool(
		'search',
		'Search everything',
		'Searches every kind of thing at once for a name or words: organizations, people, merchants and transactions, with how many card grants and cards match. Also recognizes an HCB ID or link. Start here when you don\'t know what kind of thing the user means.',
		z.object({ query: z.string().trim().min(2).max(200).describe('Words, a name, or an HCB ID or link') }),
		async ({ query }) => {
			const single = /^[A-Za-z0-9_-]+$/.test(query) || /^https?:\/\//.test(query);
			const [target, names, shops, txns] = await Promise.all([
				single ? resolveLike(query) : null,
				preview(query, 5),
				merchants(query, false, 5),
				search({ q: query, sort: 'date', dir: 'desc', page: 1, size: 10 })
			]);
			return compact({
				match: target && { kind: kindOf(target), url: k.link(target) },
				organizations: {
					total: names.counts.orgs,
					// A private org's slug isn't an HCB slug: get_private_org takes it, the other org tools don't.
					top: names.orgs.map((o) =>
						o.private
							? { name: o.name, private_slug: o.slug, not_public: 'transparency mode is off on HCB; get_private_org has its transfers with public organizations', url: k.link(`/private/${o.slug}`) }
							: { slug: o.slug, name: o.name, balance_usd: usd(o.balance), url: k.link(`/org/${o.slug}`) }
					)
				},
				people: { total: names.counts.users, top: names.users.map((u) => userHit(k, u)) },
				merchants: shops.map((m) => merchantRow(k, m)),
				card_grants: names.counts.grants,
				cards: names.counts.cards,
				transactions: compact({
					total: txns.totals.count,
					newest: txns.rows.map((r) => txnRow(k, r)),
					query_errors: txns.errors,
					more: 'search_transactions'
				})
			});
		}
	);

	k.tool(
		'search_transactions',
		'Search transactions',
		`Searches transactions across all organizations (or one, with org:slug) using the site's search box syntax, and totals what matches by organization, type and month.\n\n${SYNTAX}`,
		z.object({
			query: z.string().max(500).default('').describe('Search box syntax, e.g. org:hq type:donation after:2026'),
			sort: z.enum(['date', 'amount', 'org', 'memo']).default('date'),
			direction: z.enum(['desc', 'asc']).default('desc'),
			page: z.number().int().min(1).max(1000).default(1),
			page_size: z.number().int().min(1).max(50).default(20)
		}),
		async ({ query, sort, direction, page, page_size }) =>
			txnResult(k, await search({ q: query, sort, dir: direction, page, size: page_size }))
	);

	k.tool(
		'search_orgs',
		'Search organizations',
		'Finds organizations by name, slug or description, or lists them by category, country, frozen funds, whether HCB\'s directory lists them, or ranges of balance, money raised and transactions. Sorted by best name match when there\'s a query, else by the chosen sort. Only lists organizations that are public on HCB now. One that went private is missing here, so if none of the names is exactly the one asked about, try get_org with that name before answering. Never answer with a similarly named organization as if it were the same one.',
		z.object({
			query: z
				.string()
				.max(200)
				.default('')
				.describe(
					'Words to match, plus filters: is:frozen, is:unlisted, is:private (only organizations with transparency mode off, known from their transfers; -is:private leaves them out), is:demo (demo accounts on HCB, not set up yet; left out otherwise), balance:>1000, raised:10000.. or raised:500..2000 (dollars), transactions:<10, category:, country:"United States", continent:Europe (or Asia, Africa, Oceania, "North America", "South America"), creator:"Alex Ren" or creator:usr_ID (who made the organization), parent:ysws (sub-organizations of an organization, by slug or name; parent:none for ones that are not a sub-organization). Put - in front of a filter to leave matches out, e.g. -is:frozen'
				),
			category: z.string().max(60).optional().describe('e.g. hackathon, hack_club, robotics_team, nonprofit, climate'),
			country: z.string().max(60).optional().describe('Country name, e.g. United States'),
			frozen: z.boolean().optional().describe('true for only organizations whose funds HCB froze, false to leave them out'),
			listed: z.boolean().optional().describe("false for only organizations that are public but not in HCB's directory"),
			sort: z.enum(['balance', 'raised', 'recent_activity', 'transactions', 'name']).default('balance'),
			page: z.number().int().min(1).max(200).default(1),
			page_size: z.number().int().min(1).max(50).default(20)
		}),
		async ({ query, category, country, frozen, listed, sort, page, page_size }) => {
			const { text: q, filters, errors } = modeFilters('orgs', query);
			let where = sql`${searchableOrgs(filters)} and ${orgFilters(filters)}`;
			if (q) where = sql`${where} and (o.name ilike ${like(q)} or o.slug ilike ${like(q)} or o.description ilike ${like(q)})`;
			if (category) where = sql`${where} and o.category = ${category.toLowerCase().replace(/[\s-]+/g, '_')}`;
			if (country) where = sql`${where} and o.country ilike ${country.replace(/[\\%_]/g, (c) => '\\' + c)}`;
			if (frozen !== undefined) where = sql`${where} and coalesce(o.frozen, false) = ${frozen}`;
			if (listed !== undefined) where = sql`${where} and o.listed = ${listed}`;
			const order = {
				balance: sql`o.balance_cents desc nulls last`,
				raised: sql`o.total_raised_cents desc nulls last`,
				recent_activity: sql`o.last_activity_at desc nulls last`,
				transactions: sql`o.txn_total desc nulls last`,
				name: sql`o.name`
			}[sort];
			const rank = q ? sql`(o.slug = ${q.toLowerCase()} or lower(o.name) = ${q.toLowerCase()}) desc, (o.name ilike ${like(q)}) desc,` : sql``;
			const [rows, [{ total }], privates, gone] = await Promise.all([
				sql<{ slug: string; name: string; category: string | null; country: string | null; balance: number | null; raised: number | null; txns: number | null; last: Date | null; frozen: boolean; listed: boolean }[]>`
					select o.slug, o.name, o.category, o.country, o.balance_cents::float8 as balance, o.total_raised_cents::float8 as raised,
						o.txn_total as txns, o.last_activity_at as last, coalesce(o.frozen, false) as frozen, o.listed
					from orgs o where ${where}
					order by ${rank} ${order}, o.name
					limit ${page_size} offset ${(page - 1) * page_size}
				`,
				sql<{ total: number }[]>`select count(*)::int as total from orgs o where ${where}`,
				// Organizations with transparency mode off, known from their transfers: by name, or all of them with is:private.
				privateRows(q, filters, page, page_size),
				q ? wentPrivate(q) : null
			]);
			return {
				...(gone ? { went_private: `"${gone}" is private on HCB now.` } : {}),
				total,
				page,
				pages: Math.max(1, Math.ceil(total / page_size)),
				...(errors.length ? { query_errors: errors } : {}),
				rows: rows.map((o) =>
					compact({
						slug: o.slug,
						name: o.name,
						category: o.category,
						country: o.country,
						balance_usd: usd(o.balance),
						total_raised_usd: usd(o.raised),
						transactions: o.txns,
						last_activity: day(o.last),
						frozen: o.frozen,
						unlisted: !o.listed,
						url: k.link(`/org/${o.slug}`)
					})
				),
				...(privates.length
					? {
							...(privateFilters(filters).only
								? { private_total: (await sql<{ n: number }[]>`select count(*)::int as n from private_orgs where ${q ? sql`name ilike ${like(q)}` : sql`true`}`)[0].n }
								: {}),
							private_orgs: privates.map((o) => ({ name: o.name, private_slug: o.slug, transfers: o.transfers, url: k.link(`/private/${o.slug}`) })),
							private_orgs_note: 'Transparency mode is off on HCB, so their finances aren\'t public; get_private_org has their transfers with public organizations.'
						}
					: {})
			};
		}
	);

	k.tool(
		'search_users',
		'Search people',
		'Finds people on public HCB organizations by name, with their organizations, transactions and spending, the people with the most transactions first. Leave the name empty to list everyone that way. With org, only people on that organization\'s team or with transactions there (org_members lists a whole team).',
		z.object({
			name: z.string().trim().max(100).default(''),
			org: z.string().trim().min(1).max(300).optional().describe('Slug, org_ ID, HCB link or exact name'),
			page: z.number().int().min(1).max(400).default(1)
		}),
		async ({ name, org, page }) => {
			// The same search as the site's people tab: an empty one lists everyone, busiest first.
			const words = modeFilters('users', name).text;
			const r = await searchMode('users', org ? `${words} org:${(await orgArg(org)).id}`.trim() : words, page, 25);
			if (r.mode !== 'users') throw new Error('unexpected mode');
			return { total: r.total, page, pages: r.pages, ...(r.errors.length ? { query_errors: r.errors } : {}), rows: r.rows.map((u) => userHit(k, u)) };
		}
	);

	k.tool(
		'search_cards',
		'Search cards',
		'Finds cards across organizations by card name or owner, newest first, with what each spent. Includes the cards behind card grants.',
		z.object({
			query: z
				.string()
				.trim()
				.max(200)
				.default('')
				.describe('Words to match, plus status:active (or frozen, canceled, inactive) and type:virtual or type:physical. Put - in front to leave matches out, e.g. -status:canceled'),
			page: z.number().int().min(1).max(1000).default(1)
		}),
		async ({ query, page }) => {
			const r = await searchMode('cards', query, page, 25);
			if (r.mode !== 'cards') throw new Error('unexpected mode');
			return { total: r.total, page, pages: r.pages, ...(r.errors.length ? { query_errors: r.errors } : {}), rows: r.rows.map((c) => cardHit(k, c)) };
		}
	);

	k.tool(
		'search_card_grants',
		'Search card grants',
		'Finds card grants (money an organization gives someone to spend on a card) by recipient or purpose, newest first. The query also takes status:active (or invited, returned, expired, converted, frozen, fraudulent) and amount:>100 or amount:10..50 in dollars; -status:expired leaves out matches.',
		z.object({ query: z.string().trim().max(200).default(''), page: z.number().int().min(1).max(1000).default(1) }),
		async ({ query, page }) => {
			const r = await searchMode('grants', query, page, 25);
			if (r.mode !== 'grants') throw new Error('unexpected mode');
			return { total: r.total, page, pages: r.pages, ...(r.errors.length ? { query_errors: r.errors } : {}), rows: r.rows.map((g) => grantHit(k, g)) };
		}
	);

	k.tool(
		'search_merchants',
		'Search merchants',
		'Lists places organizations use their cards, by how many organizations shop there. A merchant needs card transactions from at least two organizations. Spellings of the same name count as one merchant; with exact=true, each exact spelling is its own row. Leave the query empty for the most used ones.',
		z.object({ query: z.string().trim().max(100).default(''), exact: z.boolean().default(false), limit: z.number().int().min(1).max(100).default(20) }),
		async ({ query, exact, limit }) => ({ rows: (await merchants(query, exact, limit)).map((m) => merchantRow(k, m, exact)) })
	);

	k.tool(
		'resolve',
		'Look up an HCB ID or link',
		'Says what an HCB ID (txn_, org_, usr_, act_, don_, crd_, a card grant ID...), an hcb.hackclub.com link or a link here is, and gives its page here. Then use the ID with get_transaction, get_org, get_user, get_card or get_card_grant, or the slug of a private organization with get_private_org.',
		z.object({ id_or_link: z.string().trim().min(1).max(500) }),
		async ({ id_or_link }) => {
			const path = await resolveLike(id_or_link);
			if (!path) throw new Miss(`Nothing here matches "${id_or_link}". It may be on an organization with transparency mode off, or too new to show up yet.`);
			const id = decodeURIComponent(path.split('/')[2] ?? '');
			return compact({ kind: kindOf(path), id: path.startsWith('/?') ? decodeURIComponent(path.split('%3A')[1] ?? '') : id, url: k.link(path) });
		}
	);
}

/** search_orgs' private matches: the top 5 by name, or a page of them with is:private. Other filters rule them out. */
function privateRows(q: string, filters: Parameters<typeof privateFilters>[0], page: number, size: number) {
	const { only, none, others } = privateFilters(filters);
	if (none || others || (!q && !only) || (!only && page > 1)) return [];
	const name = q ? sql`name ilike ${like(q)}` : sql`true`;
	return sql<{ slug: string; name: string; transfers: number }[]>`
		select slug, name, transfers from private_orgs where ${name} order by transfers desc, name
		limit ${only ? size : 5} offset ${only ? (page - 1) * size : 0}
	`;
}

/** The name of an org that went private, when `q` is exactly its name or slug and no public org has either. */
async function wentPrivate(q: string) {
	const exact = sql`(o.slug = ${q.toLowerCase()} or lower(o.name) = ${q.toLowerCase()})`;
	const [org] = await sql<{ name: string }[]>`
		select o.name from orgs o where o.stale and ${exact}
			and not exists (select 1 from orgs o where not o.stale and ${exact})
		limit 1
	`;
	return org?.name ?? null;
}

/** The path here for an ID or link, or null. */
async function resolveLike(input: string) {
	const found = idFromInput(input);
	if ('path' in found) return found.path;
	for (const id of found.ids) {
		const path = await resolveId(id);
		if (path && (await exists(path))) return path;
	}
	return null;
}

// resolveId trusts txn_, org_ and usr_ prefixes without looking, since the pages 404 on their own.
async function exists(path: string) {
	const [kind, id] = path.split('/').slice(1).map(decodeURIComponent);
	if (kind === 'txn') return (await sql`select 1 from transactions where id = ${id}`).length > 0;
	if (kind === 'org') return (await sql`select 1 from orgs where id = ${id} or slug = ${id}`).length > 0;
	if (kind === 'user') return (await sql`select 1 from users where id = ${id}`).length > 0;
	if (kind === 'grant') return (await sql`select 1 from card_grants where id = ${id}`).length > 0;
	if (kind === 'card') return (await sql`select 1 from objects where id = ${id} and kind = 'card'`).length > 0;
	if (kind === 'private') return (await sql`select 1 from private_orgs where slug = ${id}`).length > 0;
	return true;
}

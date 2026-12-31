// Every crawl operation, used by both the worker and the CLI.

import { sql } from '../src/lib/server/db';
import { changed, whenChanged } from './changes';
import { EXPAND, HttpError, ShapeError, checkColumns, getHtml, getPage, getOne, getText, limiter } from './hcb';
import { CSV_COLUMNS, directoryOrgShape, objectShape, orgShape, transactionShape, transferShape } from './shapes';
import { TemplateError, cardGrantRows, grantItemRows, paymentRows, type CardGrantRow, type GrantItemRow, type PaymentRow } from './html';
import {
	OBJECT_ENDPOINTS,
	directoryRow,
	exportRows,
	objectKind,
	subOrgLinks,
	type ApiTransaction
} from './normalize';
import {
	PAYMENT_TXN_TYPES,
	linkGrantCards,
	linkGrantReturns,
	linkTransfers,
	relinkGrantCards,
	retryDeadlock,
	storeCardGrants,
	storeExportRows,
	storeGrantItems,
	storePayments,
	upsertObjects,
	upsertOrgs,
	upsertTransactions
} from './store';

const PER_PAGE = 100;

/** HCB answers 404 or 403 for things that exist but aren't public. */
const notPublic = (err: unknown) => err instanceof HttpError && (err.status === 404 || err.status === 403);

export interface OrgRef {
	id: string;
	slug: string;
}

export async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
	const queue = [...items];
	await Promise.all(
		Array.from({ length: Math.min(size, queue.length) }, async () => {
			for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
		})
	);
}

// ---------------------------------------------------------------- orgs

/** The public org list. Listed orgs that vanish get re-checked one by one. */
export async function crawlOrgList() {
	const first = await getPage('/organizations', orgShape, { page: 1, per_page: PER_PAGE });
	const seen = new Set(first.items.map((o) => o.id));
	await upsertOrgs(first.items);
	const pages = first.totalPages ?? 1;
	await pool(
		Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2),
		6,
		async (page) => {
			const res = await getPage('/organizations', orgShape, { page, per_page: PER_PAGE });
			await upsertOrgs(res.items);
			for (const o of res.items) seen.add(o.id);
		}
	);
	if (first.total !== null && seen.size < first.total * 0.95) {
		throw new Error(`org list looks incomplete (${seen.size} of ${first.total}), skipping stale checks`);
	}
	const gone = await sql<{ id: string }[]>`
		select id from orgs where listed and not stale and not (id = any(${[...seen]}))
	`;
	for (const o of gone) await refreshOrg(o.id);
	return { listed: seen.size, gone: gone.length };
}

/**
 * Re-fetches one org by id. Transparent-but-unlisted orgs still answer, and
 * get listed = false. A 404 means it went private: keep the data, mark it stale.
 */
export async function refreshOrg(id: string): Promise<'public' | 'private'> {
	try {
		const org = await getOne(`/organizations/${id}`, orgShape);
		// Anything fetched one by one isn't on the public list.
		await upsertOrgs([org], false);
		return 'public';
	} catch (err) {
		if (notPublic(err)) {
			await sql`update orgs set stale = true where id = ${id}`;
			return 'private';
		}
		throw err;
	}
}

/** Unlisted orgs aren't in the list crawl, so refresh them directly. */
export async function refreshUnlistedOrgs() {
	const orgs = await sql<{ id: string }[]>`select id from orgs where not listed and not stale`;
	await pool(orgs, 4, async (o) => {
		await refreshOrg(o.id);
	});
	return orgs.length;
}

// ---------------------------------------------------------------- transactions

export async function txnCount(orgId: string): Promise<number> {
	const res = await getPage(`/organizations/${orgId}/transactions`, transactionShape, { per_page: 1 });
	return res.total ?? 0;
}

function trackPage(org: OrgRef, items: ApiTransaction[], ids: Set<string>, page: number) {
	let repeats = 0;
	for (const t of items) {
		if (ids.has(t.id)) {
			repeats++;
			console.warn(`${org.slug}: ${t.id} listed twice (page ${page})`);
		}
		ids.add(t.id);
	}
	return repeats;
}

/**
 * Every page of an org's transactions. When the crawl accounts for every row
 * (distinct ids + repeats = x-total, unchanged during the crawl), rows we
 * didn't see are gone from HCB (regrouped or removed) and get marked deleted.
 * The rows stay, and get unmarked if HCB lists them again.
 */
export async function crawlOrgFull(org: OrgRef) {
	const [run] = await sql<{ id: number; started_at: Date }[]>`
		insert into crawl_runs (org_id) values (${org.id}) returning id, started_at
	`;
	const ids = new Set<string>();
	let rows = 0;
	let repeats = 0;
	let pages = 0;
	try {
		const fetchPage = async (page: number) => {
			const res = await getPage(`/organizations/${org.id}/transactions`, transactionShape, {
				page,
				per_page: PER_PAGE,
				expand: EXPAND
			});
			await upsertTransactions(res.items, org.id);
			rows += res.items.length;
			pages++;
			repeats += trackPage(org, res.items, ids, page);
			return res;
		};
		const first = await fetchPage(1);
		await pool(
			Array.from({ length: Math.max(0, (first.totalPages ?? 1) - 1) }, (_, i) => i + 2),
			4,
			async (page) => {
				await fetchPage(page);
			}
		);
		// A single page can't shift mid-crawl, so its x-total still holds.
		const after = (first.totalPages ?? 1) <= 1 ? (first.total ?? 0) : await txnCount(org.id);
		let deleted = 0;
		if (after === first.total && ids.size + repeats === after) {
			const res = await sql`
				update transactions set deleted_at = now()
				where org_id = ${org.id} and source = 'ledger' and last_seen_at < ${run.started_at} and deleted_at is null
			`;
			deleted = res.count;
			changed('ledger', deleted);
		}
		await sql`
			update crawl_runs set finished_at = now(), pages = ${pages}, rows_fetched = ${rows},
				distinct_ids = ${ids.size}, total_before = ${first.total}, total_after = ${after}
			where id = ${run.id}
		`;
		await sql`
			update orgs set txn_total = ${after}, txn_crawled_at = now(), count_checked_at = now()
			where id = ${org.id}
		`;
		return { txns: ids.size, pages, deleted, moved: after !== first.total };
	} catch (err) {
		await sql`
			update crawl_runs set finished_at = now(), pages = ${pages}, rows_fetched = ${rows},
				distinct_ids = ${ids.size}, error = ${String(err)} where id = ${run.id}
		`;
		throw err;
	}
}

/**
 * The newest pages only, until rows are older than `since`. Pending rows come
 * first in HCB's listing, then settled rows newest first.
 */
export async function crawlOrgRecent(org: OrgRef, since: string, maxPages = 50) {
	let pages = 0;
	let txns = 0;
	let total: number | null = null;
	for (let page = 1; page <= maxPages; page++) {
		const res = await getPage(`/organizations/${org.id}/transactions`, transactionShape, {
			page,
			per_page: PER_PAGE,
			expand: EXPAND
		});
		await upsertTransactions(res.items, org.id);
		if (page === 1) total = res.total;
		pages++;
		txns += res.items.length;
		const settled = res.items.filter((t) => !t.pending && t.date);
		const reachedOld = settled.length > 0 && settled.every((t) => t.date! < since);
		if (reachedOld || page >= (res.totalPages ?? 1)) break;
	}
	if (total !== null) await sql`update orgs set txn_total = ${total} where id = ${org.id}`;
	return { pages, txns };
}

// ---------------------------------------------------------------- objects

/**
 * Which per-org endpoints can have anything, judging by the org's transactions.
 * An org with no transactions can still have issued cards or unpaid invoices,
 * and invoices, transfers, ACH, wire, Wise and checks can exist without a
 * transaction (canceled, unpaid...). Donations, fees and reimbursements never
 * showed up without a matching transaction, so those are skipped then.
 */
export async function objectEndpointsFor(orgId: string) {
	const rows = await sql<{ type: string | null }[]>`select distinct type from transactions where org_id = ${orgId} and source = 'ledger'`;
	if (!rows.length) return ['cards', 'invoices'];
	const types = new Set(rows.map((r) => r.type));
	const needsType: Record<string, string> = {
		donations: 'donation',
		hcb_fees: 'hcb_fee',
		reimbursed_expenses: 'reimbursed_expense'
	};
	return OBJECT_ENDPOINTS.filter((e) => !needsType[e] || types.has(needsType[e]));
}

/**
 * Every per-org endpoint that can have records (see objectEndpointsFor), all
 * pages. Like transactions, records we didn't see are marked deleted, but only
 * for an endpoint whose x-total matches what we got.
 */
export async function crawlOrgObjects(org: OrgRef) {
	const started = new Date();
	let records = 0;
	let requests = 0;
	let deleted = 0;
	await pool(await objectEndpointsFor(org.id), 2, async (endpoint) => {
		const ids = new Set<string>();
		const fetchPage = async (page: number) => {
			const res = await getPage(`/organizations/${org.id}/${endpoint}`, objectShape(objectKind(endpoint)), { page, per_page: PER_PAGE });
			requests++;
			await upsertObjects(res.items, org.id, endpoint);
			for (const o of res.items) ids.add(o.id);
			return res;
		};
		let first;
		try {
			first = await fetchPage(1);
		} catch (err) {
			if (notPublic(err)) return;
			throw err;
		}
		const more = Array.from({ length: Math.max(0, (first.totalPages ?? 1) - 1) }, (_, i) => i + 2);
		await pool(more, 2, async (page) => {
			await fetchPage(page);
		});
		records += ids.size;
		if (first.total === ids.size) {
			const res = await sql`
				update objects set deleted_at = now()
				where org_id = ${org.id} and kind = ${objectKind(endpoint)}
					and last_seen_at < ${started} and deleted_at is null
			`;
			deleted += res.count;
			changed('cards', objectKind(endpoint) === 'card' && res.count);
		}
	});
	await sql`update orgs set objects_crawled_at = now() where id = ${org.id}`;
	return { records, requests, deleted };
}

// ---------------------------------------------------------------- discovery

const noteLedgerOrgs = whenChanged(['ledger'], () => sql`
	insert into org_refs (id, source)
	select distinct raw -> 'organization' ->> 'id', 'ledger'
	from transactions
	where source = 'ledger' and raw -> 'organization' ->> 'id' <> org_id
	on conflict do nothing
`);

/**
 * Finds orgs we don't have yet: ids named by rows on other ledgers, and the
 * other side of unpaired transfers (one lookup per transfer, `limit` per run).
 * Then fetches each new id; transparent ones become unlisted orgs.
 */
export async function discover(limit = 60, lookupTransfers = true) {
	await noteLedgerOrgs();

	// Transfers whose memo names an org we don't have go first (and more of them), since their answer
	// decides whether that name gets a page: one per name without a page yet, then the rest.
	const transfers = await sql<{ id: string; linked_id: string; org_id: string }[]>`
		(select id, linked_id, org_id from (
			select distinct on (other_slug) id, linked_id, org_id from transactions
			where type = 'transfer' and counterparty_org_id is null and other_slug is not null and transfer_lookup is null
				and other_slug not in (select slug from private_orgs)
			order by other_slug, date desc nulls last
		) x
		limit ${lookupTransfers ? limit * 4 : 0})
		union
		(select id, linked_id, org_id from transactions
		where type = 'transfer' and counterparty_org_id is null and other_slug is not null and transfer_lookup is null
		order by date desc nulls last
		limit ${lookupTransfers ? limit * 4 : 0})
		union
		(select id, linked_id, org_id from transactions
		where type = 'transfer' and counterparty_org_id is null and transfer_checked_at is null
			and linked_id is not null
		order by date desc nulls last
		limit ${lookupTransfers ? limit : 0})
	`;
	let found = 0;
	await pool(transfers, 4, async (t) => {
		let answer = 'public';
		try {
			const x = await getOne(`/transfers/${t.linked_id}`, transferShape).catch((err) => {
				// Recorded already; one odd transfer shouldn't hold up the rest.
				if (err instanceof ShapeError) return null;
				throw err;
			});
			if (!x) answer = 'odd';
			const others = [x?.organization?.id, x?.source_organization?.id].filter(
				(id): id is string => Boolean(id) && id !== t.org_id
			);
			// HCB leaves the sending org out when it isn't public.
			if (x && !x.source_organization) answer = 'private';
			for (const id of others) {
				const res = await sql`insert into org_refs (id, source) values (${id}, 'transfer') on conflict do nothing`;
				found += res.count;
			}
		} catch (err) {
			if (!notPublic(err)) throw err;
			answer = (err as HttpError).status === 403 ? 'private' : 'missing';
		}
		await sql`update transactions set transfer_checked_at = now(), transfer_lookup = ${answer} where id = ${t.id}`;
	});

	const pending = await sql<{ id: string }[]>`
		select r.id from org_refs r
		where r.status = 'pending' and not exists (select 1 from orgs o where o.id = r.id)
		limit 30
	`;
	let added = 0;
	await pool(pending, 4, async (r) => {
		const status = await refreshOrg(r.id).catch((err) => {
			if (notPublic(err)) return 'private' as const;
			throw err;
		});
		if (status === 'public') {
			added++;
			await enqueue('full', r.id, 40);
		}
		await sql`update org_refs set status = ${status}, checked_at = now() where id = ${r.id}`;
	});
	// Refs that are already orgs (listed) are just resolved.
	await sql`update org_refs r set status = 'public', checked_at = now()
		where status = 'pending' and exists (select 1 from orgs o where o.id = r.id)`;

	return { transfersChecked: transfers.length, newRefs: found, orgsAdded: added };
}

// ---------------------------------------------------------------- org tree and directory

/**
 * Reads sub_organizations.csv for orgs not checked in 30 days, biggest first.
 * Orgs that already have sub-orgs are read again daily, so new ones get their parent soon.
 * HCB's org list leaves out some public orgs, but their parents list them.
 * New ids go to org_refs, where discover() looks them up.
 */
export async function crawlSubOrgs(limit = 25) {
	const orgs = await sql<{ id: string; slug: string }[]>`
		select id, slug from orgs
		where not stale and (
			sub_orgs_checked_at is null
			or sub_orgs_checked_at < now() - interval '30 days'
			or (
				sub_orgs_checked_at < now() - interval '1 day'
				and exists (select 1 from org_parents p where p.parent_id = orgs.id)
			)
		)
		order by sub_orgs_checked_at nulls first, txn_total desc nulls last
		limit ${limit}
	`;
	let links = 0;
	let refs = 0;
	await pool(orgs, 2, async (o) => {
		let csv: string | null = null;
		try {
			csv = await getText(`https://hcb.hackclub.com/${o.slug}/sub_organizations.csv`, 'text/csv');
			if (csv?.trim()) await checkColumns('/:slug/sub_organizations.csv', csv, CSV_COLUMNS.sub_organizations);
		} catch (err) {
			// 400 for orgs that can't have sub-orgs, 403/404 for ones that aren't public.
			if (!(err instanceof HttpError && err.status < 500)) throw err;
		}
		const rows = csv ? subOrgLinks(csv) : [];
		if (rows.length) {
			await sql`
				insert into org_parents ${sql(rows)}
				on conflict (id) do update set parent_id = excluded.parent_id, tags = excluded.tags, seen_at = now()
			`;
			const ids = rows.map((r) => r.id).sort();
			const res = await retryDeadlock(
				() => sql`
					insert into org_refs (id, source)
					select r.id, 'sub_org' from unnest(${ids}::text[]) as r (id)
					where not exists (select 1 from orgs o where o.id = r.id)
					on conflict do nothing
				`
			);
			links += rows.length;
			refs += res.count;
		}
		await sql`update orgs set sub_orgs_checked_at = now() where id = ${o.id}`;
	});
	return { checked: orgs.length, links, newRefs: refs };
}

/** Pages through /directory/organizations for fields the org endpoint lacks. */
export async function crawlDirectory() {
	let updated = 0;
	let refs = 0;
	for (let page = 1; ; page++) {
		const { items, totalPages } = await getPage('/directory/organizations', directoryOrgShape, { page, per_page: 100 });
		const rows = items.filter((o) => o?.id?.startsWith('org_')).map(directoryRow);
		for (const r of rows) {
			const res = await sql`
				update orgs set description = ${r.description}, country_code = ${r.country_code}, country = ${r.country},
					continent = ${r.continent}, missions = ${r.missions}, climate = ${r.climate},
					partners = ${r.partners ? sql.json(r.partners as never) : null}, directory_seen_at = now()
				where id = ${r.id}
			`;
			updated += res.count;
		}
		if (rows.length) {
			const ids = rows.map((r) => r.id).sort();
			const res = await retryDeadlock(
				() => sql`
					insert into org_refs (id, source)
					select r.id, 'directory' from unnest(${ids}::text[]) as r (id)
					where not exists (select 1 from orgs o where o.id = r.id)
					on conflict do nothing
				`
			);
			refs += res.count;
		}
		if (!items.length || (totalPages !== null && page >= totalPages)) break;
	}
	return { updated, newRefs: refs };
}

/**
 * Fetches the CSV export for small orgs whose ledger changed since the last one
 * (and at most weekly). HCB only streams it for orgs with 300 or fewer
 * transactions; bigger ones get a form page, which getText turns into null.
 */
export async function crawlExports(limit = 30) {
	const orgs = await sql<{ id: string; slug: string }[]>`
		select id, slug from orgs
		where not stale and txn_total between 1 and 300 and txn_crawled_at is not null
			and (export_fetched_at is null or (export_fetched_at < txn_crawled_at and export_fetched_at < now() - interval '7 days'))
		order by export_fetched_at nulls first, txn_total desc
		limit ${limit}
	`;
	const totals = { orgs: orgs.length, rows: 0, matched: 0, categorized: 0, skipped: 0 };
	await pool(orgs, 3, async (o) => {
		let csv: string | null = null;
		try {
			csv = await getText(`https://hcb.hackclub.com/exports/${o.slug}.csv`, 'text/csv');
			if (csv?.trim()) await checkColumns('/exports/:slug.csv', csv, CSV_COLUMNS.export);
		} catch (err) {
			if (!(err instanceof HttpError && err.status < 500)) throw err;
		}
		if (csv === null) totals.skipped++;
		else {
			const r = await storeExportRows(o.id, exportRows(csv, o.id));
			totals.rows += r.rows;
			totals.matched += r.matched;
			totals.categorized += r.categorized;
		}
		await sql`update orgs set export_fetched_at = now() where id = ${o.id}`;
	});
	return totals;
}

// ---------------------------------------------------------------- HTML pages

const HCB = 'https://hcb.hackclub.com';

/** Pages through an HTML list until a page comes back short. Null when HCB redirects away (not public). */
async function htmlPages<T>(
	url: (page: number) => string,
	parse: (html: string) => T[],
	per: number,
	opts: { headers?: Record<string, string>; follow?: (redirect: URL) => string | null } = {}
): Promise<T[] | null> {
	const out: T[] = [];
	for (let page = 1; page <= 500; page++) {
		let res = await getHtml(url(page), opts.headers);
		// One hop is allowed when the caller recognizes where it leads.
		const next = res.redirect ? opts.follow?.(new URL(res.redirect)) : null;
		if (next) res = await getHtml(next, opts.headers);
		if (res.redirect !== undefined) return page === 1 ? null : out;
		let rows: T[];
		try {
			rows = parse(res.html);
		} catch (err) {
			if (err instanceof TemplateError) err.url ??= url(page);
			throw err;
		}
		out.push(...rows);
		if (rows.length < per) return out;
	}
	throw new Error(`${url(1)}: more than 500 pages`);
}

type HtmlPageKind = 'payments' | 'card-grants' | 'grant-spending';

/** After this many parse failures in 6 hours, a page type pauses (likely a template change). */
const HTML_ERROR_LIMIT = 5;

async function htmlPaused(page: HtmlPageKind) {
	const [r] = await sql<{ n: number }[]>`
		select count(*)::int as n from html_errors where page = ${page} and at > now() - interval '6 hours'
	`;
	return r.n >= HTML_ERROR_LIMIT;
}

/** Records a page that didn't parse. Anything else is rethrown. */
async function htmlFailed(page: HtmlPageKind, err: unknown) {
	if (!(err instanceof TemplateError)) throw err;
	const url = err.url ?? '?';
	console.warn(`html scrape failed: ${page} ${url}: ${err.message}`);
	await sql`insert into html_errors (page, url, message) values (${page}, ${url}, ${err.message})`;
}

const PAYMENTS_PER = 100;

/** /:slug/transfers, or /:slug/payments for orgs on HCB's newer payments page. */
export async function fetchPayments(slug: string): Promise<PaymentRow[] | null> {
	let base = `${HCB}/${slug}/transfers`;
	return htmlPages((page) => `${base}?per=${PAYMENTS_PER}&page=${page}`, paymentRows, PAYMENTS_PER, {
		follow: (to) => {
			if (to.pathname !== `/${slug}/payments` || base.endsWith('/payments')) return null;
			// The redirect drops the query, so keep asking for /payments directly.
			base = `${HCB}/${slug}/payments`;
			return `${base}?per=${PAYMENTS_PER}&page=1`;
		}
	});
}

/**
 * Payments pages for orgs that send money out by check, ACH, wire, Wise or PayPal.
 * Refetched when a new outgoing payment shows up on the ledger; orgs whose page
 * needs a login are tried again after 30 days.
 */
export async function crawlPayments(limit = 20) {
	if (await htmlPaused('payments')) return { paused: true, orgs: 0, rows: 0, matched: 0, named: 0, denied: 0, failed: 0 };
	const orgs = await sql<{ id: string; slug: string }[]>`
		select o.id, o.slug from orgs o
		where not o.stale and o.txn_crawled_at is not null
			and exists (
				select 1 from transactions t where t.org_id = o.id and t.source = 'ledger' and t.deleted_at is null
					and t.amount_cents < 0 and t.type in ${sql(PAYMENT_TXN_TYPES)}
			)
			and (
				o.payments_fetched_at is null
				or (o.payments_state = 'denied' and o.payments_fetched_at < now() - interval '30 days')
				or (o.payments_state = 'ok' and exists (
					select 1 from transactions t where t.org_id = o.id and t.source = 'ledger'
						and t.type in ${sql(PAYMENT_TXN_TYPES)} and t.first_seen_at > o.payments_fetched_at
				))
			)
		order by o.payments_fetched_at nulls first, o.txn_total desc nulls last
		limit ${limit}
	`;
	const totals = { paused: false, orgs: orgs.length, rows: 0, matched: 0, named: 0, denied: 0, failed: 0 };
	await pool(orgs, 2, async (o) => {
		let rows: PaymentRow[] | null = null;
		try {
			rows = await fetchPayments(o.slug);
		} catch (err) {
			if (notPublic(err)) rows = null;
			else {
				await htmlFailed('payments', err);
				totals.failed++;
				// Marked as fetched anyway, so one odd page doesn't hold up the rest.
				await sql`update orgs set payments_fetched_at = now() where id = ${o.id}`;
				return;
			}
		}
		if (rows === null) totals.denied++;
		else {
			const r = await storePayments(o.id, rows);
			totals.rows += r.rows;
			totals.matched += r.matched;
			totals.named += r.named;
		}
		await sql`update orgs set payments_fetched_at = now(), payments_state = ${rows === null ? 'denied' : 'ok'} where id = ${o.id}`;
	});
	return totals;
}

const GRANTS_PER = 200;

export async function fetchCardGrants(slug: string): Promise<CardGrantRow[] | null> {
	// The list only renders inside its turbo frame; without the header HCB redirects to the overview.
	return htmlPages(
		(page) => `${HCB}/${slug}/card_grants/card_overview?per=${GRANTS_PER}&page=${page}`,
		cardGrantRows,
		GRANTS_PER,
		{ headers: { 'Turbo-Frame': 'card_grant_card_overview' } }
	);
}

/**
 * Card grant lists for orgs that give out grants. Refetched when a new grant
 * shows up on the ledger, and weekly while the org has active grants (to catch
 * spending, expiry and cancellations).
 */
/** Marks grants whose list we couldn't read as having no avatar, so they aren't refetched every round. */
const noPhotos = (orgId: string) =>
	sql`update card_grants set recipient_photo = '' where org_id = ${orgId} and recipient_photo is null`;

export async function crawlCardGrants(limit = 10) {
	if (await htmlPaused('card-grants')) return { paused: true, orgs: 0, grants: 0, funded: 0, denied: 0, failed: 0 };
	const orgs = await sql<{ id: string; slug: string }[]>`
		select o.id, o.slug from orgs o
		where not o.stale and o.txn_crawled_at is not null
			and exists (select 1 from transactions t where t.org_id = o.id and t.source = 'ledger' and t.type = 'card_grant')
			and (
				o.card_grants_fetched_at is null
				or exists (
					select 1 from transactions t where t.org_id = o.id and t.source = 'ledger' and t.type = 'card_grant'
						and t.first_seen_at > o.card_grants_fetched_at
				)
				or (o.card_grants_fetched_at < now() - interval '7 days'
					and exists (select 1 from card_grants g where g.org_id = o.id and g.status = 'Active'))
				-- Lists fetched before recipient avatars were kept (migration 016).
				or exists (select 1 from card_grants g where g.org_id = o.id and g.recipient_photo is null)
			)
		order by o.card_grants_fetched_at nulls first, o.txn_total desc nulls last
		limit ${limit}
	`;
	const totals = { paused: false, orgs: orgs.length, grants: 0, funded: 0, denied: 0, failed: 0 };
	await pool(orgs, 2, async (o) => {
		let rows: CardGrantRow[] | null = null;
		try {
			rows = await fetchCardGrants(o.slug);
		} catch (err) {
			if (notPublic(err)) rows = null;
			else {
				await htmlFailed('card-grants', err);
				totals.failed++;
				await sql`update orgs set card_grants_fetched_at = now() where id = ${o.id}`;
				await noPhotos(o.id);
				return;
			}
		}
		if (rows === null) {
			totals.denied++;
			await noPhotos(o.id);
		} else {
			const r = await storeCardGrants(o.id, rows);
			totals.grants += r.grants;
			totals.funded += r.funded;
		}
		await sql`update orgs set card_grants_fetched_at = now() where id = ${o.id}`;
	});
	changed('grants', orgs.length);
	return totals;
}

const SPENDING_PER = 200;

/**
 * Spending pages for grants that have spent money, refetched when the balance
 * moves. They tie swipes to the grant (once one swipe's card is looked up,
 * linkGrantCards() adds the rest) and carry current receipt and comment counts.
 */
export async function crawlGrantSpending(limit = 60) {
	if (await htmlPaused('grant-spending'))
		return { paused: true, grants: 0, charges: 0, matched: 0, denied: 0, failed: 0, cards: 0, swipes: 0, left: 0 };
	const grants = await sql<{ id: string; org_id: string; balance_cents: number }[]>`
		select g.id, g.org_id, g.balance_cents::float8 as balance_cents from card_grants g
		where g.balance_cents < g.amount_cents
			and (
				g.spending_fetched_at is null or g.spending_balance_cents is distinct from g.balance_cents
				-- A pending charge can settle without the balance moving.
				or (g.spending_fetched_at < now() - interval '12 hours'
					and g.id in (select grant_id from card_grant_items where status = 'pending'))
			)
		order by g.spending_balance_cents is not distinct from g.balance_cents, g.spending_fetched_at nulls first, g.created_at desc
		limit ${limit}
	`;
	const totals = { paused: false, grants: grants.length, charges: 0, matched: 0, denied: 0, failed: 0 };
	await pool(grants, 6, async (g) => {
		let rows: GrantItemRow[] | null = null;
		try {
			rows = await htmlPages(
				(page) => `${HCB}/grants/${g.id}/spending?frame=1&per=${SPENDING_PER}&page=${page}`,
				grantItemRows,
				SPENDING_PER
			);
		} catch (err) {
			if (!notPublic(err)) {
				await htmlFailed('grant-spending', err);
				totals.failed++;
				await sql`
					update card_grants set spending_fetched_at = now(), spending_balance_cents = balance_cents where id = ${g.id}
				`;
				return;
			}
		}
		if (rows === null) {
			totals.denied++;
			await sql`
				update card_grants set spending_fetched_at = now(), spending_balance_cents = balance_cents where id = ${g.id}
			`;
			return;
		}
		const r = await storeGrantItems(g, rows);
		totals.charges += r.charges;
		totals.matched += r.matched;
	});
	changed('grants', grants.length);
	const linked = await relinkGrantCards();
	return { ...totals, cards: 0, swipes: 0, left: 0, ...linked };
}

// ---------------------------------------------------------------- jobs

export type JobKind = 'full' | 'recent' | 'objects';

/** Queues a job, or bumps an already queued one to the higher priority. */
export async function enqueue(kind: JobKind, orgId: string, priority: number, since?: string) {
	await sql`
		insert into jobs (kind, org_id, priority, since)
		values (${kind}, ${orgId}, ${priority}, ${since ?? null})
		on conflict (kind, org_id) do update set
			priority = greatest(jobs.priority, excluded.priority),
			since = least(jobs.since, excluded.since),
			run_after = least(jobs.run_after, now())
	`;
}

export { linkGrantCards, relinkGrantCards, linkGrantReturns, linkTransfers, limiter };

// ---------------------------------------------------------------- gate 1

export async function gateReport() {
	const rows = await sql<
		{ slug: string; txn_total: number; stored: number; rows_fetched: number; distinct_ids: number; error: string | null }[]
	>`
		select o.slug, o.txn_total, (select count(*)::int from transactions t where t.org_id = o.id and t.source = 'ledger' and t.deleted_at is null) as stored,
			r.rows_fetched, r.distinct_ids, r.error
		from orgs o
		join lateral (
			select rows_fetched, distinct_ids, error from crawl_runs
			where org_id = o.id and finished_at is not null
			order by started_at desc limit 1
		) r on true
		order by o.txn_total desc nulls last
	`;
	const problems: string[] = [];
	let ok = 0;
	for (const r of rows) {
		if (r.error) {
			problems.push(`${r.slug}: last crawl failed: ${r.error}`);
			continue;
		}
		const repeats = r.rows_fetched - r.distinct_ids;
		if (r.stored === r.distinct_ids && r.stored + repeats === r.txn_total) ok++;
		else problems.push(`${r.slug}: stored ${r.stored}, x-total ${r.txn_total}, repeats ${repeats}`);
	}
	return { ok, attempted: rows.length, problems };
}

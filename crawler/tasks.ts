// Every crawl operation, used by both the worker and the CLI.

import { sql } from '../src/lib/server/db';
import { EXPAND, HttpError, getPage, getOne, getText, limiter } from './hcb';
import {
	OBJECT_ENDPOINTS,
	directoryRow,
	exportRows,
	objectKind,
	subOrgLinks,
	type ApiDirectoryOrg,
	type ApiObject,
	type ApiOrg,
	type ApiTransaction
} from './normalize';
import { linkTransfers, retryDeadlock, storeExportRows, upsertObjects, upsertOrgs, upsertTransactions } from './store';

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
	const first = await getPage<ApiOrg>('/organizations', { page: 1, per_page: PER_PAGE });
	const seen = new Set(first.items.map((o) => o.id));
	await upsertOrgs(first.items);
	const pages = first.totalPages ?? 1;
	await pool(
		Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2),
		6,
		async (page) => {
			const res = await getPage<ApiOrg>('/organizations', { page, per_page: PER_PAGE });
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
		const org = await getOne<ApiOrg>(`/organizations/${id}`);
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
	const res = await getPage(`/organizations/${orgId}/transactions`, { per_page: 1 });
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
			const res = await getPage<ApiTransaction>(`/organizations/${org.id}/transactions`, {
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
		const res = await getPage<ApiTransaction>(`/organizations/${org.id}/transactions`, {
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
			const res = await getPage<ApiObject>(`/organizations/${org.id}/${endpoint}`, { page, per_page: PER_PAGE });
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
		}
	});
	await sql`update orgs set objects_crawled_at = now() where id = ${org.id}`;
	return { records, requests, deleted };
}

// ---------------------------------------------------------------- discovery

/**
 * Finds orgs we don't have yet: ids named by rows on other ledgers, and the
 * other side of unpaired transfers (one lookup per transfer, `limit` per run).
 * Then fetches each new id; transparent ones become unlisted orgs.
 */
export async function discover(limit = 60, lookupTransfers = true) {
	await sql`
		insert into org_refs (id, source)
		select distinct raw -> 'organization' ->> 'id', 'ledger'
		from transactions
		where source = 'ledger' and raw -> 'organization' ->> 'id' <> org_id
		on conflict do nothing
	`;

	const transfers = await sql<{ id: string; linked_id: string; org_id: string }[]>`
		select id, linked_id, org_id from transactions
		where type = 'transfer' and counterparty_org_id is null and transfer_checked_at is null
			and linked_id is not null
		order by date desc nulls last
		limit ${lookupTransfers ? limit : 0}
	`;
	let found = 0;
	await pool(transfers, 4, async (t) => {
		try {
			const x = await getOne<{ organization?: { id?: string }; source_organization?: { id?: string } }>(
				`/transfers/${t.linked_id}`
			);
			const others = [x.organization?.id, x.source_organization?.id].filter(
				(id): id is string => Boolean(id) && id !== t.org_id
			);
			for (const id of others) {
				const res = await sql`insert into org_refs (id, source) values (${id}, 'transfer') on conflict do nothing`;
				found += res.count;
			}
		} catch (err) {
			if (!notPublic(err)) throw err;
		}
		await sql`update transactions set transfer_checked_at = now() where id = ${t.id}`;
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
 * HCB's org list leaves out some public orgs, but their parents list them.
 * New ids go to org_refs, where discover() looks them up.
 */
export async function crawlSubOrgs(limit = 25) {
	const orgs = await sql<{ id: string; slug: string }[]>`
		select id, slug from orgs
		where not stale and (sub_orgs_checked_at is null or sub_orgs_checked_at < now() - interval '30 days')
		order by sub_orgs_checked_at nulls first, txn_total desc nulls last
		limit ${limit}
	`;
	let links = 0;
	let refs = 0;
	await pool(orgs, 2, async (o) => {
		let csv: string | null = null;
		try {
			csv = await getText(`https://hcb.hackclub.com/${o.slug}/sub_organizations.csv`, 'text/csv');
		} catch (err) {
			// 400 for orgs that can't have sub-orgs, 403/404 for ones that aren't public.
			if (!(err instanceof HttpError && err.status < 500)) throw err;
		}
		const rows = csv ? subOrgLinks(csv) : [];
		if (rows.length) {
			await sql`
				insert into org_parents ${sql(rows)}
				on conflict (id) do update set parent_id = excluded.parent_id, seen_at = now()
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
		const { items, totalPages } = await getPage<ApiDirectoryOrg>('/directory/organizations', { page, per_page: 100 });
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

export { linkTransfers, limiter };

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

// Crawler CLI.
//
//   bun crawler/cli.ts orgs                     all public orgs, users and members
//   bun crawler/cli.ts txns <slug|id> [...]     every transaction for these orgs
//   bun crawler/cli.ts subset [--big 20] [--random 80] [--budget 1400] [--seed 1]
//                                               HQ + the biggest orgs + a random spread,
//                                               capped at roughly --budget page requests
//   bun crawler/cli.ts check                    gate 1: stored rows vs each org's x-total
//   bun crawler/cli.ts link                     pair up both sides of transfers between crawled orgs

import { sql } from '../src/lib/server/db';
import { EXPAND, getPage, limiter } from './hcb';
import type { ApiOrg, ApiTransaction } from './normalize';
import { linkTransfers, upsertOrgs, upsertTransactions } from './store';

const PER_PAGE = 100;

function flag(args: string[], name: string, fallback: number): number {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? Number(args[i + 1]) : fallback;
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
	const queue = [...items];
	await Promise.all(
		Array.from({ length: Math.min(size, queue.length) }, async () => {
			for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
		})
	);
}

async function crawlOrgs() {
	const first = await getPage<ApiOrg>('/organizations', { page: 1, per_page: PER_PAGE });
	await upsertOrgs(first.items);
	const pages = first.totalPages ?? 1;
	let done = 1;
	const seen = new Set(first.items.map((o) => o.id));
	await pool(
		Array.from({ length: pages - 1 }, (_, i) => i + 2),
		6,
		async (page) => {
			const res = await getPage<ApiOrg>('/organizations', { page, per_page: PER_PAGE });
			await upsertOrgs(res.items);
			for (const o of res.items) seen.add(o.id);
			done++;
			if (done % 10 === 0) console.log(`org pages ${done}/${pages}`);
		}
	);
	// Orgs missing from a complete list have probably gone private: keep the data, mark it.
	const stale = await sql`update orgs set stale = true where not (id = any(${[...seen]})) and not stale returning id`;
	console.log(`orgs: ${seen.size} listed (API says ${first.total}), ${stale.length} newly stale`);
}

async function txnCount(orgId: string): Promise<number> {
	const res = await getPage(`/organizations/${orgId}/transactions`, { per_page: 1 });
	return res.total ?? 0;
}

async function crawlOrgTransactions(org: { id: string; slug: string }) {
	const [run] = await sql<{ id: number }[]>`insert into crawl_runs (org_id) values (${org.id}) returning id`;
	const ids = new Set<string>();
	let rows = 0;
	let pagesFetched = 0;
	try {
		const fetchPage = async (page: number) => {
			const res = await getPage<ApiTransaction>(`/organizations/${org.id}/transactions`, {
				page,
				per_page: PER_PAGE,
				expand: EXPAND
			});
			await upsertTransactions(res.items, org.id);
			rows += res.items.length;
			pagesFetched++;
			for (const t of res.items) {
				if (ids.has(t.id)) console.warn(`${org.slug}: ${t.id} listed twice (page ${page}, pending=${t.pending}, ${t.amount_cents}c)`);
				ids.add(t.id);
				if (t.organization.id !== org.id) console.warn(`${org.slug}: ${t.id} belongs to ${t.organization.id}, stored under ${org.id}`);
			}
			return res;
		};

		const first = await fetchPage(1);
		const totalPages = first.totalPages ?? 1;
		await pool(
			Array.from({ length: totalPages - 1 }, (_, i) => i + 2),
			4,
			async (page) => {
				await fetchPage(page);
			}
		);
		const after = await txnCount(org.id);
		await sql`
			update crawl_runs set finished_at = now(), pages = ${pagesFetched}, rows_fetched = ${rows},
				distinct_ids = ${ids.size}, total_before = ${first.total}, total_after = ${after}
			where id = ${run.id}
		`;
		await sql`update orgs set txn_total = ${after}, txn_crawled_at = now() where id = ${org.id}`;
		const note = after !== first.total ? ` (x-total moved ${first.total} -> ${after})` : '';
		console.log(`${org.slug}: ${ids.size} txns in ${pagesFetched} pages${note} [${limiter.total} requests so far]`);
	} catch (err) {
		await sql`update crawl_runs set finished_at = now(), pages = ${pagesFetched}, rows_fetched = ${rows},
			distinct_ids = ${ids.size}, error = ${String(err)} where id = ${run.id}`;
		console.error(`${org.slug}: failed: ${err}`);
	}
}

async function crawlTxns(refs: string[]) {
	const orgs = await sql<{ id: string; slug: string }[]>`
		select id, slug from orgs where slug = any(${refs}) or id = any(${refs})
	`;
	const missing = refs.filter((r) => !orgs.some((o) => o.slug === r || o.id === r));
	if (missing.length) console.warn(`not in orgs table (run "orgs" first?): ${missing.join(', ')}`);
	await pool(orgs, 2, crawlOrgTransactions);
	console.log(`linked ${await linkTransfers()} transfer sides`);
}

function seededRandom(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

async function crawlSubset(args: string[]) {
	const big = flag(args, 'big', 20);
	const randomCount = flag(args, 'random', 80);
	const budget = flag(args, 'budget', 1400);
	const rand = seededRandom(flag(args, 'seed', 1));

	const all = await sql<{ id: string; slug: string; total_raised_cents: number | null }[]>`
		select id, slug, total_raised_cents from orgs where not stale order by id
	`;
	if (!all.length) throw new Error('orgs table is empty, run "orgs" first');

	const picked = new Map<string, { id: string; slug: string }>();
	const hq = all.find((o) => o.slug === 'hq');
	if (hq) picked.set(hq.id, hq);
	for (const o of [...all].sort((a, b) => Number(b.total_raised_cents ?? 0) - Number(a.total_raised_cents ?? 0))) {
		if (picked.size >= 1 + big) break;
		picked.set(o.id, o);
	}
	const rest = all.filter((o) => !picked.has(o.id));
	for (let i = rest.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[rest[i], rest[j]] = [rest[j], rest[i]];
	}
	for (const o of rest.slice(0, randomCount)) picked.set(o.id, o);

	// One cheap count call per candidate, then keep orgs in pick order while they fit the budget.
	const candidates = [...picked.values()];
	const counts = new Map<string, number>();
	await pool(candidates, 6, async (o) => {
		counts.set(o.id, await txnCount(o.id));
	});
	let pages = candidates.length;
	const chosen: { id: string; slug: string }[] = [];
	for (const o of candidates) {
		const cost = Math.max(1, Math.ceil((counts.get(o.id) ?? 0) / PER_PAGE)) + 1;
		if (pages + cost > budget) {
			console.log(`skipping ${o.slug} (${counts.get(o.id)} txns, over budget)`);
			continue;
		}
		pages += cost;
		chosen.push(o);
	}
	console.log(`crawling ${chosen.length} orgs, ~${pages} requests`);
	await pool(chosen, 2, crawlOrgTransactions);
	console.log(`linked ${await linkTransfers()} transfer sides`);
}

async function check() {
	const rows = await sql<
		{ slug: string; txn_total: number; stored: number; rows_fetched: number; distinct_ids: number }[]
	>`
		select o.slug, o.txn_total, count(t.id)::int as stored, r.rows_fetched, r.distinct_ids
		from orgs o
		left join transactions t on t.org_id = o.id
		left join lateral (
			select rows_fetched, distinct_ids from crawl_runs
			where org_id = o.id and error is null and finished_at is not null
			order by started_at desc limit 1
		) r on true
		where o.txn_crawled_at is not null
		group by o.slug, o.txn_total, r.rows_fetched, r.distinct_ids
		order by o.txn_total desc nulls last
	`;
	let ok = 0;
	for (const r of rows) {
		// The listing can repeat a row (a stale pending entry shows again at the
		// top), and x-total counts both copies, so repeats aren't a crawl miss.
		const dupes = r.rows_fetched - r.distinct_ids;
		if (r.stored === r.distinct_ids && r.stored + dupes === r.txn_total) {
			ok++;
			if (dupes) console.log(`${r.slug}: matches, API listed ${dupes} row(s) twice`);
			continue;
		}
		console.log(
			`${r.slug}: stored ${r.stored}, x-total ${r.txn_total}` +
				(dupes ? `, API repeated ${dupes} ids across pages` : '')
		);
	}
	const failed = await sql<{ slug: string; error: string }[]>`
		select distinct on (r.org_id) o.slug, r.error from crawl_runs r join orgs o on o.id = r.org_id
		order by r.org_id, r.started_at desc
	`;
	const errored = failed.filter((f) => f.error);
	for (const f of errored) console.log(`${f.slug}: last crawl failed: ${f.error}`);
	console.log(`gate 1: ${ok}/${failed.length} attempted orgs match exactly, ${errored.length} failed`);
}

const [cmd, ...args] = process.argv.slice(2);
try {
	if (cmd === 'orgs') await crawlOrgs();
	else if (cmd === 'txns') await crawlTxns(args);
	else if (cmd === 'subset') await crawlSubset(args);
	else if (cmd === 'check') await check();
	else if (cmd === 'link') console.log(`linked ${await linkTransfers()} transfer sides`);
	else console.log('usage: bun crawler/cli.ts orgs | txns <slug...> | subset [--big N --random N --budget N --seed N] | check');
} finally {
	await sql.end();
	if (limiter.total) console.log(`${limiter.total} HCB requests`);
}

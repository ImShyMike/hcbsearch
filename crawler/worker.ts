// The always-on worker: runs scheduled loops and works through the job queue.
//
// Schedules (all through the same rate limiter):
//   org list      hourly     refresh every listed org, queue a full crawl for new ones
//   unlisted      daily      refresh orgs found outside the list
//   hot           every 60s  read /activities back to the last event seen (up to 60 pages, so
//                            a few days offline), queue a recent crawl for orgs that changed;
//                            the orgs each event carries keep balances current
//   count check   every 5m   100 orgs per round (~6h cycle), compare x-total to what we store;
//                            paused while the queue is busy (e.g. during the backfill) and
//                            until the history walk and first records pass finish
//   rescan        daily      last 30 days for orgs with recent activity, to catch settled
//                            amounts and edited memos
//   discover      every 10m  find transparent orgs that aren't listed (transfer lookups paused
//                            like count checks)
//   activity      non-stop   walk the activity feed's history once, storing every event (and
//   history                  exact transaction times), 30 pages per run with 3 in flight;
//                            paused while the queue is busy
//   objects       every 10m  queue orgs whose cards, invoices, transfers... are a week old or
//                            never fetched; these jobs run last, when nothing else is queued
//   feed txns     every 2m   turn transactions that only the activity feed shows (card grant
//                            spending) into searchable rows; no requests
//   feed cards    every 2m   look up which card each of those card charges used, for swipes read
//                            before the feed was expanded (newer ones carry their card); waits
//                            for the first passes, then fills in about 120 a minute
//   link          every 2m   pair both sides of transfers, when something changed
//   payments      every 5m   20 orgs' payments pages (HTML): check and PayPal recipients, "For"
//                            text and statuses; refetched when the ledger shows a new payment
//   card grants   every 5m   10 orgs' card grant lists (HTML); refetched on new grants, weekly
//                            while grants are active
//   grant         every 2m   spending pages (HTML) of grants that spent money, up to 300 a round;
//   spending                 their swipes join the grant and skip the card lookup (feed cards
//                            holds off on orgs whose grant pages aren't all fetched yet)
//   yellow pages  every 6h   merchant logos from Hack Club's yellow_pages on GitHub, downloaded
//                            again only when it has a new commit
//
// Only one worker runs at a time (Postgres advisory lock), so `start` and `dev`
// can't both crawl.

import { sql } from '../src/lib/server/db';
import { changed, whenChanged } from './changes';
import { refreshMerchantIcons } from './yellow-pages';
import { HttpError, MAX_REQUESTS, ShapeError, getOne, getPage, limiter, sleep, startRequestLog } from './hcb';
import { activityShape, cardChargeShape, transactionShape } from './shapes';
import { chargeState, type ApiActivity } from './normalize';
import { applyActivityTimes, markLedgerDups, markNeverSettled, namePrivateOrgs, pairGrantCards, refreshMerchantNames, promoteFeedTransactions, upsertActivities } from './store';
import {
	crawlOrgFull,
	crawlOrgList,
	crawlOrgObjects,
	crawlOrgRecent,
	crawlCardGrants,
	crawlDirectory,
	crawlExports,
	crawlGrantSpending,
	crawlPayments,
	crawlSubOrgs,
	discover,
	enqueue,
	linkGrantReturns,
	linkTransfers,
	pool,
	refreshUnlistedOrgs,
	relinkGrantCards,
	type JobKind
} from './tasks';

const LOCK_ID = 7_313_001;
const JOB_SLOTS = Number(process.env.WORKER_JOBS ?? 3);
const BUSY_QUEUE = 20;

const MIN = 60_000;
const HOUR = 60 * MIN;

// How far back the hot loop pages after the server was off: 60 pages of 50 events, a few days of HCB.
const HOT_MAX_PAGES = 60;

const isoDaysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Queued jobs, minus the low-priority objects ones, which never count as busy. */
async function queuedJobs() {
	const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from jobs where kind <> 'objects'`;
	return n;
}

/**
 * True while the activity history walk or the first records pass is still
 * going. Count checks and transfer lookups wait until then, so those two get
 * the whole request budget; the hot loop still catches new activity.
 */
async function firstPassesRunning() {
	const [{ running }] = await sql<{ running: boolean }[]>`
		select coalesce((select cursor from scheduler_state where name = 'activity-history'), '') <> 'done'
			or exists (select 1 from orgs where not stale and objects_crawled_at is null) as running
	`;
	return running;
}

/** Remembers org ids we don't have, for discovery to look up. */
async function noteOrgRefs(ids: string[], source: string) {
	if (!ids.length) return;
	await sql`
		insert into org_refs (id, source)
		select r.id, ${source} from unnest(${ids}::text[]) as r (id)
		where not exists (select 1 from orgs o where o.id = r.id)
		on conflict do nothing
	`;
}

let stopping = false;
let running = false;
/** Set while the worker runs: let go of the lock's connection, and write out the last request counts. */
let release: (() => Promise<void>) | null = null;
/** Jobs this process has claimed and not finished, so a stop can hand back exactly these. */
const runningJobs = new Set<number>();

function log(msg: string) {
	console.log(`[worker ${new Date().toISOString().slice(11, 19)}] ${msg}`);
}

// ---------------------------------------------------------------- re-checks

// These read whole tables, so they only run when something they read changed (see changes.ts).

const link = whenChanged(['ledger', 'grants', 'orgs'], async () => {
	const sides = await linkTransfers();
	// Naming private orgs goes by which transfers have both sides.
	changed('ledger', sides);
	return `${sides} transfer sides linked, ${await linkGrantReturns()} canceled grants paired with their return`;
});

const feedTransactions = whenChanged(['feed', 'ledger', 'grants', 'orgs'], async () => {
	let added = 0;
	for (let i = 0; i < 25; i++) {
		const n = await promoteFeedTransactions(2000);
		added += n;
		if (n < 2000) break;
	}
	const dups = await markLedgerDups();
	const unsettled = await markNeverSettled();
	return `${added} feed transactions added, ${dups} duplicate flags changed, ${unsettled} never-settled flags changed`;
});

let privateOrgs = 0;
const nameOrgs = whenChanged(['ledger', 'orgs'], namePrivateOrgs);

let grantCards = { paired: 0, unclear: 0 };
const pairCards = whenChanged(['ledger', 'cards', 'grants'], pairGrantCards);

// Some pages are due again after a while, so these also look every hour.
const fetchedAll = { maxAge: HOUR, settled: (r: { paused: boolean; orgs: number }) => !r.paused && !r.orgs };
const payments = whenChanged(['ledger'], () => crawlPayments(20), fetchedAll);
const cardGrants = whenChanged(['ledger'], () => crawlCardGrants(30), fetchedAll);

/** Feed swipes to look up the card of, or whether they settled. */
const swipesToLookUp = whenChanged(
	['ledger', 'grants'],
	async (early: boolean, all: boolean) => {
		const unclear = sql`exists (
			select 1 from transactions l
			where l.org_id = f.org_id and l.source = 'ledger' and l.user_id = f.user_id and l.type = 'card_charge'
		)`;
		// Swipes matched to a grant's spending page all get looked up too: the match goes by amount,
		// merchant and time, and people on the same trip make identical swipes. The first one per grant
		// goes first, to learn the grant's card. Unmatched swipes in orgs whose grant pages aren't all
		// fetched yet wait: those pages will explain most of them for free.
		const pending = sql`(
			select org_id from card_grants where spending_fetched_at is null and balance_cents < amount_cents
			union
			select o.id from orgs o where o.card_grants_fetched_at is null and not o.stale
				and exists (select 1 from transactions t where t.org_id = o.id and t.source = 'ledger' and t.type = 'card_grant')
		)`;
		// Swipes in an org with grant spending pages still to fetch wait for them, since those pages
		// explain the same swipes.
		const needed = sql`f.org_id not in ${pending}`;
		return sql<{ id: string; charge: string | null }[]>`
			select f.id, f.raw -> 'card_charge' ->> 'id' as charge from transactions f
			where f.source = 'feed' and f.type = 'card_charge' and (
				-- Swipes from the feed since it was read with expand=card_charge already name their card.
				(f.card_checked_at is null and f.card_id is null and ${needed} and (${all} or ${unclear}))
				-- Shown swipes still pending after a week: asked whether they settled, then every 3 days while
				-- HCB says pending. Declined ones get hidden.
				or (f.pending and not f.never_settled and not f.ledger_dup and f.date < now() - interval '7 days'
					and f.raw -> 'card_charge' ->> 'id' is not null
					and (f.charge_state is null or (f.charge_state = 'pending' and f.card_checked_at < now() - interval '3 days')))
			)
			-- Stuck pending swipes show up wrong, so they go first. A grant's first looked-up swipe gives
			-- every other swipe on its card the grant.
			order by (f.pending and f.date < now() - interval '7 days') desc, (f.card_grant_id is not null and not exists (
				select 1 from card_grants g where g.id = f.card_grant_id and g.card_id is not null
			)) desc, case when f.card_grant_id is null and f.card_id is null then ${unclear} end desc nulls last, f.date desc nulls last
			limit ${early ? (all ? 260 : 40) : Number(process.env.FEED_CARD_LOOKUPS ?? 240)}
		`;
	},
	{ maxAge: HOUR, settled: (rows) => !rows.length }
);

// ---------------------------------------------------------------- schedules

interface Schedule {
	name: string;
	every: number;
	run: () => Promise<string>;
}

const schedules: Schedule[] = [
	{
		name: 'yellow-pages',
		every: 6 * HOUR,
		async run() {
			const [state] = await sql<{ cursor: string | null }[]>`select cursor from scheduler_state where name = 'yellow-pages'`;
			const { sha, result } = await refreshMerchantIcons(state?.cursor ?? null);
			await sql`update scheduler_state set cursor = ${sha} where name = 'yellow-pages'`;
			return result;
		}
	},
	{
		name: 'org-list',
		every: HOUR,
		async run() {
			const res = await crawlOrgList();
			// Backfill: every org we've never crawled gets a full crawl.
			const queued = await sql`
				insert into jobs (kind, org_id, priority)
				select 'full', id, 10 from orgs where txn_crawled_at is null and not stale
				on conflict (kind, org_id) do nothing
			`;
			return `${res.listed} listed, ${res.gone} gone from the list, ${queued.count} queued for backfill`;
		}
	},
	{
		name: 'unlisted',
		every: 24 * HOUR,
		async run() {
			return `${await refreshUnlistedOrgs()} unlisted orgs refreshed`;
		}
	},
	{
		name: 'hot',
		every: MIN,
		async run() {
			const [state] = await sql<{ cursor: string | null }[]>`select cursor from scheduler_state where name = 'hot'`;
			const cursor = state?.cursor ?? null;
			let newest = cursor;
			// Org id -> its newest and oldest new event.
			const orgs = new Map<string, { newest: string; oldest: string }>();
			const txnIds: string[] = [];
			let reached = !cursor;
			let refreshed = 0;
			let page = 1;
			for (; page <= HOT_MAX_PAGES; page++) {
				const res = await getPage('/activities', activityShape, { page, per_page: 50, expand: 'card_charge' });
				const stored = await upsertActivities(res.items);
				txnIds.push(...stored.txnIds);
				refreshed += stored.orgs;
				if (page === 1 && res.total !== null) {
					await sql`update scheduler_state set total = ${res.total} where name = 'activity-history'`;
				}
				const fresh = res.items.filter((a) => !cursor || a.created_at > cursor);
				for (const a of fresh) {
					if (!newest || a.created_at > newest) newest = a.created_at;
					const id = a.organization?.id;
					if (!id) continue;
					const seen = orgs.get(id);
					if (!seen) orgs.set(id, { newest: a.created_at, oldest: a.created_at });
					else if (a.created_at < seen.oldest) seen.oldest = a.created_at;
				}
				// First run, or this page reached events seen before: no need to go further.
				// After the server was off, that can take many pages.
				if (!cursor || fresh.length < res.items.length || res.items.length === 0) {
					reached = true;
					break;
				}
			}
			// The cursor only moves once the whole catch-up worked, so a failed page retries from the top.
			if (newest !== cursor) await sql`update scheduler_state set cursor = ${newest} where name = 'hot'`;
			await applyActivityTimes(txnIds);
			if (!cursor) return 'cursor set';

			let queued = 0;
			for (const [id, at] of orgs) {
				const [known] = await sql`update orgs set last_activity_at = ${at.newest} where id = ${id} returning txn_crawled_at`;
				if (!known) {
					await sql`insert into org_refs (id, source) values (${id}, 'activity') on conflict do nothing`;
				} else if (known.txn_crawled_at) {
					// Three days back, or further when the oldest new event is older than that.
					const oldest = new Date(new Date(at.oldest).getTime() - 86_400_000).toISOString().slice(0, 10);
					const since = isoDaysAgo(3);
					await enqueue('recent', id, 100, oldest < since ? oldest : since);
					queued++;
				}
			}
			const caughtUp = page > 1 ? `, caught up over ${Math.min(page, HOT_MAX_PAGES)} pages` : '';
			const gap = reached ? '' : `, gave up after ${HOT_MAX_PAGES} pages: older new events were skipped`;
			return `${orgs.size} orgs active, ${queued} queued, ${refreshed} org balances updated${caughtUp}${gap}`;
		}
	},
	{
		name: 'count-check',
		every: 5 * MIN,
		async run() {
			const n = await queuedJobs();
			if (n > BUSY_QUEUE) return `skipped, ${n} jobs queued`;
			if (await firstPassesRunning()) return 'skipped until the history walk and first records pass finish';
			const orgs = await sql<{ id: string; slug: string; stored: number; repeats: number; count_mismatches: number }[]>`
				select o.id, o.slug, o.count_mismatches,
					(select count(*)::int from transactions t where t.org_id = o.id and t.source = 'ledger' and t.deleted_at is null) as stored,
					coalesce((select r.rows_fetched - r.distinct_ids from crawl_runs r
						where r.org_id = o.id and r.error is null and r.finished_at is not null
						order by r.started_at desc limit 1), 0) as repeats
				from orgs o
				where not o.stale and o.txn_crawled_at is not null
				order by o.count_checked_at nulls first
				limit 100
			`;
			let mismatched = 0;
			const check = async (o: (typeof orgs)[number]) => {
				const res = await getPage(`/organizations/${o.id}/transactions`, transactionShape, { per_page: 1 });
				const total = res.total ?? 0;
				if (total === o.stored + o.repeats) {
					await sql`update orgs set count_checked_at = now(), txn_total = ${total}, count_mismatches = 0 where id = ${o.id}`;
					return;
				}
				mismatched++;
				// First mismatch: a cheap look at recent pages. Twice in a row: crawl it all.
				if (o.count_mismatches === 0) await enqueue('recent', o.id, 50, isoDaysAgo(30));
				else await enqueue('full', o.id, 50);
				await sql`update orgs set count_checked_at = now(), txn_total = ${total},
					count_mismatches = count_mismatches + 1 where id = ${o.id}`;
			};
			await Promise.all(orgs.map(check));
			return `${orgs.length} checked, ${mismatched} mismatched`;
		}
	},
	{
		name: 'rescan',
		every: 24 * HOUR,
		async run() {
			const since = isoDaysAgo(30);
			const res = await sql`
				insert into jobs (kind, org_id, priority, since)
				select distinct 'recent', t.org_id, 20, ${since}::date
				from transactions t join orgs o on o.id = t.org_id
				where t.date >= ${since}::date and not o.stale
				on conflict (kind, org_id) do update set since = least(jobs.since, excluded.since)
			`;
			return `${res.count} orgs queued for a 30-day rescan`;
		}
	},
	{
		name: 'discover',
		every: 10 * MIN,
		async run() {
			// While the backfill runs, most transfers are unpaired only because the
			// other org isn't crawled yet, so skip the per-transfer lookups.
			const n = await queuedJobs();
			const lookups = n <= BUSY_QUEUE && !(await firstPassesRunning());
			const r = await discover(Number(process.env.DISCOVER_TRANSFERS ?? 60), lookups);
			// Lookups say which names are private.
			changed('ledger', r.transfersChecked);
			privateOrgs = (await nameOrgs())?.orgs ?? privateOrgs;
			return `${r.transfersChecked} transfers looked up, ${r.newRefs} new org ids, ${r.orgsAdded} unlisted orgs added, ${privateOrgs} private orgs known by name`;
		}
	},
	{
		name: 'activity-history',
		// Each run takes a few minutes, so with a one-minute interval the next
		// run starts as soon as one finishes.
		every: MIN,
		async run() {
			const [state] = await sql<{ cursor: string | null }[]>`
				select cursor from scheduler_state where name = 'activity-history'
			`;
			if (state?.cursor === 'done') return 'done';
			const n = await queuedJobs();
			if (n > BUSY_QUEUE) return `waiting, ${n} jobs queued`;
			// Newest first. New activity pushes rows to later pages, so walking
			// forward can only see a row twice, never skip one. The cursor only
			// moves once the whole chunk worked, so a failure retries the chunk.
			// HCB takes about 0.3s per activity, and 100 per page hit its 30s
			// timeout on deep pages, so pages are 50. The cursor is an offset
			// (`offset:N`); a bare number is an older cursor's 100-per-page page.
			const perPage = Number(process.env.ACTIVITY_PER_PAGE ?? 50);
			const cursor = state?.cursor ?? 'offset:0';
			const offset = cursor.startsWith('offset:') ? Number(cursor.slice(7)) : (Number(cursor) - 1) * 100;
			const first = Math.floor(offset / perPage) + 1;
			const chunk = Number(process.env.ACTIVITY_PAGES ?? 30);
			const pages = Array.from({ length: chunk }, (_, i) => first + i);
			let totalPages = Infinity;
			let total: number | null = null;
			let stored = 0;
			const txnIds = new Set<string>();
			const orgIds = new Set<string>();
			let skipped = 0;
			await pool(pages, Number(process.env.ACTIVITY_CONCURRENCY ?? 4), async (page) => {
				if (page > totalPages) return;
				const res = await activitiesPage(page, perPage);
				if (res.totalPages !== null) totalPages = res.totalPages;
				if (res.total !== null) total = res.total;
				skipped += res.skipped;
				if (res.total !== null) await sql`update scheduler_state set total = ${res.total} where name = 'activity-history'`;
				const r = await upsertActivities(res.items);
				stored += r.stored;
				for (const id of r.txnIds) txnIds.add(id);
				for (const id of r.orgIds) orgIds.add(id);
			});
			await noteOrgRefs([...orgIds], 'activity');
			const nextPage = first + chunk;
			const done = nextPage > totalPages;
			const nextOffset = (nextPage - 1) * perPage;
			await sql`update scheduler_state set cursor = ${done ? 'done' : `offset:${nextOffset}`} where name = 'activity-history'`;
			const applied = await applyActivityTimes([...txnIds]);
			return `${done ? 'finished' : `up to event ${nextOffset} of ${total ?? '?'}`}, ${stored} events stored, ${applied} times applied${skipped ? `, ${skipped} skipped (HCB can't show them)` : ''}`;
		}
	},
	{
		name: 'objects',
		every: 3 * MIN,
		async run() {
			// In batches, so new orgs get in early. Checked often, since orgs with
			// no transactions only take 2 requests and a batch of them goes fast.
			const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from jobs where kind = 'objects'`;
			if (n >= 50) return `${n} still queued`;
			const res = await sql`
				insert into jobs (kind, org_id, priority)
				select 'objects', id, 5 from orgs
				where not stale and (objects_crawled_at is null or objects_crawled_at < now() - interval '7 days')
					and not exists (select 1 from jobs j where j.kind = 'objects' and j.org_id = orgs.id)
				order by objects_crawled_at nulls first, (coalesce(txn_total, 0) > 0) desc
				limit ${150 - n}
				on conflict (kind, org_id) do nothing
			`;
			return `${res.count} orgs queued`;
		}
	},
	{
		name: 'feed-txns',
		every: 2 * MIN,
		async run() {
			return (await feedTransactions()) ?? 'nothing new';
		}
	},
	{
		name: 'feed-cards',
		every: 2 * MIN,
		async run() {
			// Looking up every swipe takes hours. While the queue is busy with the
			// first passes, only the unclear ones get a trickle: swipes by someone
			// who also swipes on that org's ledger, who may hold a normal card and a
			// grant card. When the queue is quiet the budget is spare (the history
			// walk is held back by HCB's response times, not the limit), so every
			// swipe gets looked up, unclear ones first.
			const early = await firstPassesRunning();
			const n = await queuedJobs();
			if (!early && n > BUSY_QUEUE) return `waiting, ${n} jobs queued`;
			const all = !early || n < 50;
			const rows = (await swipesToLookUp(early, all)) ?? [];
			let found = 0;
			// One odd response counts as checked; most of a run being off means HCB changed the endpoint,
			// so nothing is marked and the error stands.
			const results: { id: string; card: string | null; state: string | null }[] = [];
			let odd = 0;
			await pool(rows, 6, async (r) => {
				let card: string | null = null;
				let state: string | null = null;
				if (r.charge) {
					try {
						// HCB's newer ledger engine shows a charge that never settled at $0, so the lookup
						// also says whether it was declined.
						const c = await getOne(
							`/card_charges/${r.charge}`,
							cardChargeShape,
							{ expand: 'transaction' },
							{ 'X-HCB-Transaction-Engine': 'ledger' }
						);
						card = c.card?.id ?? null;
						state = chargeState(c);
					} catch (err) {
						if (err instanceof ShapeError) odd++;
						else if (!(err instanceof HttpError && (err.status === 404 || err.status === 403))) throw err;
					}
				}
				results.push({ id: r.id, card, state });
			});
			if (odd * 2 > rows.length) throw new ShapeError('/card_charges/:id', `${odd} of ${rows.length} lookups off`);
			for (const { id, card, state } of results) {
				if (card) found++;
				await sql`
					update transactions set card_id = coalesce(${card}, card_id), card_checked_at = now(),
						charge_state = coalesce(${state}::text, charge_state), pending = pending and ${state}::text is distinct from 'settled'
					where id = ${id}
				`;
			}
			if (rows.length) {
				changed('ledger');
				await markLedgerDups();
				const g = await relinkGrantCards();
				return `${rows.length} card charges looked up, ${found} cards found, ${g?.swipes ?? 0} swipes joined their grant, ${g?.left ?? 0} left one`;
			}
			return all ? 'all looked up for now (swipes in orgs with grant pages left to fetch wait for those)' : 'unclear ones done, the rest wait for a quiet queue';
		}
	},
	{
		// HCB's org list skips some public orgs; their parents' CSVs list them.
		name: 'sub-orgs',
		every: 10 * MIN,
		async run() {
			const r = await crawlSubOrgs(30);
			return r.checked ? `${r.checked} orgs checked, ${r.links} parent links, ${r.newRefs} new org refs` : 'all checked (parents daily, the rest monthly)';
		}
	},
	{
		// CSV exports: the only public source for categories. About 5k small orgs.
		name: 'exports',
		every: 2 * MIN,
		async run() {
			// Bigger batches when the job queue leaves request budget spare.
			const r = await crawlExports((await queuedJobs()) < 50 ? 60 : 30);
			if (!r.orgs) return 'all fetched';
			return `${r.orgs} orgs, ${r.rows} rows, ${r.matched} matched, ${r.categorized} categorized, ${r.skipped} too big`;
		}
	},
	{
		name: 'payments',
		every: 5 * MIN,
		async run() {
			const r = await payments();
			if (!r) return 'all fetched';
			if (r.paused) return 'paused: too many pages failed to parse, see /status';
			if (!r.orgs) return 'all fetched';
			return `${r.orgs} orgs, ${r.rows} payments, ${r.matched} matched, ${r.named} recipients filled in, ${r.denied} need a login${r.failed ? `, ${r.failed} failed to parse` : ''}`;
		}
	},
	{
		name: 'card-grants',
		every: 5 * MIN,
		async run() {
			const r = await cardGrants();
			if (r?.paused) return 'paused: too many pages failed to parse, see /status';
			grantCards = (await pairCards()) ?? grantCards;
			const paired = `, ${grantCards.paired} grant cards matched, ${grantCards.unclear} more of unclear grants`;
			if (!r?.orgs) return `all fetched${paired}`;
			return `${r.orgs} orgs, ${r.grants} grants, ${r.funded} paired with funding rows, ${r.denied} need a login${r.failed ? `, ${r.failed} failed to parse` : ''}${paired}`;
		}
	},
	{
		name: 'grant-spending',
		every: 2 * MIN,
		async run() {
			// Most of the budget left over from card lookups (which skip swipes these pages already explain).
			const r = await crawlGrantSpending((await queuedJobs()) < 50 ? 300 : 40);
			if (r.paused) return 'paused: too many pages failed to parse, see /status';
			if (!r.grants) return 'nothing to fetch';
			return `${r.grants} grants, ${r.matched} of ${r.charges} charges matched, ${r.cards} grant cards found, ${r.swipes} swipes joined their grant, ${r.left} left one${r.failed ? `, ${r.failed} failed to parse` : ''}`;
		}
	},
	{
		name: 'directory',
		every: 24 * HOUR,
		async run() {
			const r = await crawlDirectory();
			return `${r.updated} orgs updated, ${r.newRefs} new org refs`;
		}
	},
	{
		name: 'link',
		every: 2 * MIN,
		async run() {
			return (await link()) ?? 'nothing new';
		}
	}
];

/**
 * One page of the activity feed. Now and then HCB can't render one activity
 * and the whole page fails (a 4xx, or a redirect to its login page). Then the
 * page is fetched again as pages of 10, and a failing 10 as pages of 1, so only
 * the broken activities are skipped.
 */
async function activitiesPage(
	page: number,
	perPage: number
): Promise<{ items: ApiActivity[]; total: number | null; totalPages: number | null; skipped: number }> {
	try {
		return { ...(await getPage('/activities', activityShape, { page, per_page: perPage, expand: 'card_charge' })), skipped: 0 };
	} catch (err) {
		const unrenderable = (err instanceof HttpError && err.status < 500) || err instanceof SyntaxError;
		if (!unrenderable) throw err;
		const offset = (page - 1) * perPage;
		if (perPage === 1) {
			log(`activity-history: skipped the activity at offset ${offset} (${(err as Error).message})`);
			return { items: [], total: null, totalPages: null, skipped: 1 };
		}
		const smaller = perPage > 10 && perPage % 10 === 0 ? 10 : 1;
		const out = { items: [] as ApiActivity[], total: null as number | null, totalPages: null, skipped: 0 };
		for (let o = offset; o < offset + perPage; o += smaller) {
			const r = await activitiesPage(o / smaller + 1, smaller);
			out.items.push(...r.items);
			out.skipped += r.skipped;
			out.total ??= r.total;
			// A short page that didn't skip anything is the end of the feed.
			if (r.items.length + r.skipped < smaller) break;
		}
		return out;
	}
}

const runningSchedules = new Set<string>();

async function tickSchedules() {
	const state = new Map(
		(await sql<{ name: string; last_run_at: Date | null }[]>`select name, last_run_at from scheduler_state`).map((s) => [
			s.name,
			s.last_run_at
		])
	);
	for (const s of schedules) {
		const last = state.get(s.name);
		if (runningSchedules.has(s.name) || (last && Date.now() - last.getTime() < s.every)) continue;
		runningSchedules.add(s.name);
		await sql`
			insert into scheduler_state (name, every_ms, started_at) values (${s.name}, ${s.every}, now())
			on conflict (name) do update set every_ms = excluded.every_ms, started_at = excluded.started_at
		`;
		s.run()
			.then(async (result) => {
				await sql`update scheduler_state set last_run_at = now(), last_result = ${result}, started_at = null where name = ${s.name}`;
				if (s.name !== 'hot' || !result.startsWith('0 orgs')) log(`${s.name}: ${result}`);
			})
			.catch(async (err) => {
				// Cut off by a stop: stopWorker hands it back.
				if (stopping) return;
				log(`${s.name} failed: ${err}`);
				// Retry in a few minutes rather than waiting a whole interval.
				await sql`update scheduler_state set last_result = ${'failed: ' + String(err)}, started_at = null,
					last_run_at = now() - ${s.every}::int * interval '1 millisecond' + interval '3 minutes'
					where name = ${s.name}`.catch(() => {});
			})
			.finally(() => runningSchedules.delete(s.name));
	}
}

// ---------------------------------------------------------------- jobs

interface Job {
	id: number;
	kind: JobKind;
	org_id: string;
	slug: string;
	since: string | null;
	attempts: number;
}

async function claimJob(): Promise<Job | null> {
	const [job] = await sql<Job[]>`
		update jobs j set started_at = now(), attempts = attempts + 1
		from orgs o
		where o.id = j.org_id and j.id = (
			select id from jobs where started_at is null and run_after <= now()
			order by priority desc, run_after, id
			limit 1 for update skip locked
		)
		returning j.id, j.kind, j.org_id, o.slug, j.since::text, j.attempts
	`;
	return job ?? null;
}

async function runJob(job: Job) {
	const org = { id: job.org_id, slug: job.slug };
	runningJobs.add(job.id);
	try {
		if (job.kind === 'full') {
			const r = await crawlOrgFull(org);
			log(`full ${org.slug}: ${r.txns} txns, ${r.pages} pages${r.deleted ? `, ${r.deleted} marked deleted` : ''}`);
		} else if (job.kind === 'objects') {
			const r = await crawlOrgObjects(org);
			log(`objects ${org.slug}: ${r.records} records, ${r.requests} requests${r.deleted ? `, ${r.deleted} marked deleted` : ''}`);
		} else {
			const r = await crawlOrgRecent(org, job.since ?? isoDaysAgo(3));
			log(`recent ${org.slug}: ${r.txns} rows in ${r.pages} pages`);
		}
		await sql`delete from jobs where id = ${job.id}`;
	} catch (err) {
		// Cut off by a stop: stopWorker already handed the job back.
		if (stopping) return;
		const backoff = Math.min(60, 2 ** job.attempts);
		log(`${job.kind} ${org.slug} failed (attempt ${job.attempts}), retrying in ${backoff}m: ${err}`);
		await sql`
			update jobs set started_at = null, last_error = ${String(err)},
				run_after = now() + ${backoff}::int * interval '1 minute'
			where id = ${job.id}
		`;
	} finally {
		runningJobs.delete(job.id);
	}
}

async function jobSlot() {
	while (!stopping) {
		const job = await claimJob().catch((err) => {
			log(`claim failed: ${err}`);
			return null;
		});
		if (!job) {
			await sleep(5000);
			continue;
		}
		await runJob(job);
	}
}

// ---------------------------------------------------------------- main

/**
 * Runs the worker until stopWorker. Only one worker runs at a time, through a Postgres lock. With waitForLock,
 * a second one waits for the lock instead of staying idle: during a restart, the new process takes over once the
 * old one lets go. Dev doesn't wait, so a dev server never takes over from the real one.
 */
export async function startWorker({ waitForLock = false } = {}) {
	const lock = await sql.reserve();
	const tryLock = async () => (await lock<{ ok: boolean }[]>`select pg_try_advisory_lock(${LOCK_ID}) as ok`)[0].ok;
	let ok = await tryLock();
	if (!ok && !waitForLock) {
		lock.release();
		log('another worker is already running, this one stays idle');
		return;
	}
	if (!ok) log('another worker is running, waiting for it to stop');
	while (!ok && !stopping) {
		await sleep(2000);
		ok = await tryLock();
	}
	if (!ok) return lock.release();
	// We hold the lock, so any job marked started belongs to a worker that died.
	const reset = await sql`update jobs set started_at = null where started_at is not null`;
	if (reset.count) log(`requeued ${reset.count} interrupted jobs`);
	await sql`update scheduler_state set started_at = null where started_at is not null`;
	// Every schedule's interval, so the status page can say when each runs next before it has run here.
	await sql`
		insert into scheduler_state ${sql(schedules.map((s) => ({ name: s.name, every_ms: s.every })))}
		on conflict (name) do update set every_ms = excluded.every_ms
	`;
	const requestLog = await startRequestLog();
	const { seeded } = requestLog;
	// The lock stays on its connection until the pool closes it, so a new worker can't start while this one runs.
	release = async () => {
		await requestLog.stop().catch((err) => log(`request log: ${err}`));
		lock.release();
	};
	log(
		`started: ${JOB_SLOTS} job slots, ${MAX_REQUESTS} requests per 5 minutes` +
			(seeded ? `, ${seeded} recent requests carried over` : '')
	);
	running = true;

	for (let i = 0; i < JOB_SLOTS; i++) void jobSlot();
	// The cleanup rules may have changed since the last start.
	void refreshMerchantNames()
		.then((n) => n && log(`${n} card swipes got new merchant names`))
		.catch((err) => log(`merchant names failed: ${err}`));
	setInterval(() => log(`${limiter.total} HCB requests so far`), 15 * MIN).unref();
	while (!stopping) {
		await tickSchedules().catch((err) => log(`schedule tick failed: ${err}`));
		await sleep(15_000);
	}
}

/**
 * Stops claiming work and hands back what this process was running: its jobs go back in the queue without
 * counting as a failed attempt, and its schedules run again on the next start. Crawls aren't waited for, since
 * they can take minutes. Whatever they wrote so far stays, and the next run picks up from there.
 */
export async function stopWorker() {
	if (stopping) return;
	stopping = true;
	const jobs = [...runningJobs];
	const names = [...runningSchedules];
	if (jobs.length) {
		await sql`update jobs set started_at = null, attempts = greatest(attempts - 1, 0) where id in ${sql(jobs)} and started_at is not null`;
	}
	if (names.length) await sql`update scheduler_state set started_at = null where name in ${sql(names)}`;
	await release?.();
	if (running) log(`stopped${jobs.length || names.length ? `, handed back ${jobs.length} jobs and ${names.length} schedules` : ''}`);
}

if (import.meta.main) {
	const { migrate } = await import('./migrate');
	const { onStop } = await import('../scripts/stop');
	onStop(async () => {
		await stopWorker();
		await sql.end({ timeout: 5 });
	});
	await migrate();
	await startWorker();
}

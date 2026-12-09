import { sql } from '#lib/server/db.ts';
import { MAX_REQUESTS } from '#lib/server/limits.ts';
import { kept } from '#lib/server/kept.ts';
import type { PageServerLoad } from './$types';

// Counting every transaction and record takes seconds, and these only creep up, so they're kept for
// two minutes. The job queue below is read fresh on every visit.
const bigCounts = kept(2 * 60_000, async () => {
	const [[txns], [extra]] = await Promise.all([
		sql<{ total: number; feed: number; deleted: number; expected: number }[]>`
			select (select count(*)::int from transactions where deleted_at is null and source = 'ledger') as total,
				(select count(*)::int from transactions where source = 'feed' and not ledger_dup and not never_settled) as feed,
				(select count(*)::int from transactions where deleted_at is not null) as deleted,
				(select coalesce(sum(txn_total), 0)::int from orgs where not stale) as expected
		`,
		sql<
			{
				activities: number;
				feed_total: number | null;
				records: number;
				cards: number;
				objects_crawled: number;
				payments: number;
				grants: number;
				grants_linked: number;
				grant_swipes: number;
			}[]
		>`
			select (select count(*)::int from activities) as activities,
				(select total from scheduler_state where name = 'activity-history') as feed_total,
				(select count(*)::int from objects where deleted_at is null) as records,
				(select count(*)::int from objects where deleted_at is null and kind = 'card') as cards,
				(select count(*)::int from orgs where not stale and objects_crawled_at is not null) as objects_crawled,
				(select count(*)::int from payments) as payments,
				(select count(*)::int from card_grants) as grants,
				(select count(*)::int from card_grants g where exists (select 1 from transactions t where t.card_grant_id = g.id)) as grants_linked,
				(select count(*)::int from transactions where card_grant_id is not null) as grant_swipes
		`
	]);
	return { txns, extra };
});

export const load: PageServerLoad = async () => {
	const [[orgs], { txns, extra }, jobs, running, failing, schedules, runs, refs, htmlErrors, apiErrors, [requests]] = await Promise.all([
		sql<{ total: number; crawled: number; unlisted: number; stale: number }[]>`
			select count(*) filter (where not stale)::int as total,
				count(*) filter (where not stale and txn_crawled_at is not null)::int as crawled,
				count(*) filter (where not listed and not stale)::int as unlisted,
				count(*) filter (where stale)::int as stale
			from orgs
		`,
		bigCounts(),
		sql<{ kind: string; priority: number; count: number }[]>`
			select kind, priority, count(*)::int as count from jobs where started_at is null
			group by kind, priority order by priority desc, kind
		`,
		sql<{ kind: string; slug: string; started_at: Date }[]>`
			select j.kind, o.slug, j.started_at from jobs j join orgs o on o.id = j.org_id
			where j.started_at is not null order by j.started_at
		`,
		sql<{ kind: string; slug: string; attempts: number; last_error: string; run_after: Date }[]>`
			select j.kind, o.slug, j.attempts, j.last_error, j.run_after from jobs j join orgs o on o.id = j.org_id
			where j.last_error is not null order by j.attempts desc limit 10
		`,
		sql<{ name: string; last_run_at: Date | null; last_result: string | null; every_ms: number | null; started_at: Date | null }[]>`
			select name, last_run_at, last_result, every_ms, started_at from scheduler_state order by name
		`,
		sql<{ slug: string; name: string; finished_at: Date; distinct_ids: number; pages: number; error: string | null }[]>`
			select o.slug, o.name, r.finished_at, r.distinct_ids, r.pages, r.error from crawl_runs r join orgs o on o.id = r.org_id
			where r.finished_at is not null order by r.finished_at desc limit 12
		`,
		sql<{ status: string; count: number }[]>`select status, count(*)::int as count from org_refs group by status`,
		// HTML pages that failed to parse in the last day; 5 in 6 hours pauses that page type.
		sql<{ page: string; count: number; recent: number; url: string; message: string; at: Date }[]>`
			select distinct on (page) page,
				count(*) over (partition by page)::int as count,
				count(*) filter (where at > now() - interval '6 hours') over (partition by page)::int as recent,
				url, message, at
			from html_errors where at > now() - interval '1 day'
			order by page, at desc
		`,
		// API responses and CSVs that didn't look the way they used to in the last day.
		sql<{ endpoint: string; count: number; message: string; at: Date }[]>`
			select distinct on (endpoint) endpoint, count(*) over (partition by endpoint)::int as count, message, at
			from api_errors where at > now() - interval '1 day'
			order by endpoint, at desc
		`,
		sql<{ recent: number; newest: Date | null }[]>`
			select (select coalesce(sum(n), 0)::int from hcb_requests where minute > now() - interval '5 minutes') as recent,
				(select max(created_at) from activities) as newest
		`
	]);
	return {
		orgs,
		txns,
		extra,
		jobs: [...jobs],
		running: [...running],
		failing: [...failing],
		schedules: [...schedules],
		runs: [...runs],
		refs: [...refs],
		htmlErrors: [...htmlErrors],
		apiErrors: [...apiErrors],
		requests: { recent: requests.recent, max: MAX_REQUESTS },
		newestActivity: requests.newest,
		// The web app and the worker share this process.
		server: { memory: process.memoryUsage().rss, uptime: process.uptime() * 1000 },
		now: new Date()
	};
};

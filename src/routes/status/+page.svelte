<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import { count } from '#lib/format.ts';
	import Ago from '#lib/components/Ago.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProgressNote from '#lib/components/ProgressNote.svelte';
	import { addSample, type Sample } from '#lib/progress.ts';
	import { liveRefresh } from '#lib/live.svelte.ts';
	let { data } = $props();

	// Each refresh's values, kept in sessionStorage so a reload keeps the
	// history, for "since last update" and ETAs.
	type Tracked = 'orgs' | 'feed' | 'records';
	const STORAGE_KEY = 'hcbsearch-status-history';
	let history = $state<Record<Tracked, Sample[]>>({ orgs: [], feed: [], records: [] });
	let saved: Record<Tracked, Sample[]> | null = null;
	$effect(() => {
		const t = new Date(data.now).getTime();
		const values: Record<Tracked, number> = {
			orgs: data.orgs.crawled,
			feed: data.extra.activities,
			records: data.extra.objects_crawled
		};
		if (!saved) {
			try {
				saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
			} catch {
				saved = null;
			}
			saved ??= { orgs: [], feed: [], records: [] };
		}
		for (const k of Object.keys(values) as Tracked[]) saved[k] = addSample(saved[k] ?? [], t, values[k]);
		sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
		history = { ...saved };
	});

	const live = liveRefresh(10_000);

	const queued = $derived(data.jobs.reduce((n, j) => n + j.count, 0));
	// One decimal below 10%, so early progress doesn't read as 0%.
	const percent = (n: number, of: number | null) => {
		const p = of ? Math.min(100, (n / of) * 100) : 0;
		return p < 10 ? Math.floor(p * 10) / 10 : Math.floor(p);
	};

	const figures = $derived([
		{ label: 'Organizations', value: count(data.orgs.total) },
		{ label: 'Transactions', value: count(data.txns.total + data.txns.feed) },
		{ label: 'Activity events', value: count(data.extra.activities) },
		{ label: 'HCB records', value: count(data.extra.records) },
		{ label: 'Card grants', value: count(data.extra.grants) },
		{ label: 'Payments', value: count(data.extra.payments) }
	]);

	// Once the walk is through, the rest of HCB's count is events it counts but doesn't list, so there's no ETA.
	const historyDone = $derived(data.schedules.some((s) => s.name === 'activity-history' && s.last_result === 'done'));
	const progress = $derived([
		{ label: 'Organizations crawled', done: data.orgs.crawled, of: data.orgs.total, samples: history.orgs },
		{ label: 'Activity feed history', done: data.extra.activities, of: data.extra.feed_total, samples: history.feed, finished: historyDone },
		{ label: 'Organizations with records', done: data.extra.objects_crawled, of: data.orgs.total, samples: history.records }
	]);
	const requestPct = $derived(percent(data.requests.recent, data.requests.max));

	const SCHEDULES: Record<string, string> = {
		'activity-history': 'Activity feed history',
		'card-grants': 'Card grant lists',
		'count-check': 'Transaction counts',
		directory: 'Directory',
		discover: 'Finding unlisted organizations',
		exports: 'CSV exports',
		'feed-cards': 'Cards behind feed transactions',
		'feed-txns': 'Feed-only transactions',
		'grant-spending': 'Card grant spending',
		hot: 'New activity',
		link: 'Transfer pairs',
		objects: 'Records',
		'org-list': 'Organization list',
		payments: 'Payments pages',
		rescan: 'Rescan of the last 30 days',
		'sub-orgs': 'Sub-organizations',
		unlisted: 'Unlisted organizations'
	};
	const schedules = $derived(
		data.schedules
			.map((s) => ({ ...s, label: SCHEDULES[s.name] ?? s.name }))
			.sort((a, b) => a.label.localeCompare(b.label))
	);
	// Short and fixed-width enough that refreshes don't shift the table: <1m, 5m, 2h 10m, 3d.
	const short = (ms: number) => {
		const m = Math.floor(ms / 60_000);
		if (m < 1) return '<1m';
		if (m < 60) return `${m}m`;
		const h = Math.floor(m / 60);
		if (h < 48) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
		return `${Math.floor(h / 24)}d`;
	};
	const nextRun = (s: (typeof data.schedules)[number]) => {
		if (s.started_at) return 'Running';
		if (!s.last_run_at || !s.every_ms) return '';
		const ms = new Date(s.last_run_at).getTime() + s.every_ms - new Date(data.now).getTime();
		return ms <= 0 ? 'Due' : `In ${short(ms)}`;
	};
	const mb = (bytes: number) => `${count(Math.round(bytes / 1048576))} MB`;
</script>

<Meta title="Status" description="How much of HCB has been read, and how fresh it is." image="/og/page/status" index={false} />

<PageHeader title="Status" {figures}>
	{#snippet facts()}
		Updated <Ago at={data.now} serverNow={data.now} />{#if live.paused}, paused while this tab isn't focused{:else}, refreshes every 10 seconds{/if}
	{/snippet}
</PageHeader>

{#if data.htmlErrors.length}
	<div class="notice">
		<p><strong>Some HCB pages couldn't be read in the last day.</strong> HCB may have changed a template.</p>
		<ul>
			{#each data.htmlErrors as e}
				<li>
					{e.page}: {e.count} {e.count === 1 ? 'page' : 'pages'}{#if e.recent >= 5}, <strong>paused</strong> until fewer than 5 in 6 hours{/if}.
					Latest <Ago at={e.at} serverNow={data.now} />: <a href={e.url}>{e.url}</a>, {e.message}
				</li>
			{/each}
		</ul>
	</div>
{/if}

{#if data.apiErrors.length}
	<div class="notice">
		<p><strong>Some responses from HCB's API changed format in the last day.</strong> Rows from them weren't stored.</p>
		<ul>
			{#each data.apiErrors as e}
				<li>{e.endpoint}: {e.count} {e.count === 1 ? 'time' : 'times'}. Latest <Ago at={e.at} serverNow={data.now} />: {e.message}</li>
			{/each}
		</ul>
	</div>
{/if}

<h2>Crawl</h2>
<table class="meters">
	<tbody>
		{#each progress as p (p.label)}
			{@const pct = percent(p.done, p.of)}
			<tr>
				<th scope="row">{p.label}</th>
				<td class="meter"><div class="bar" role="progressbar" aria-label={p.label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style="width: {pct}%"></div></div></td>
				<td class="num">{count(p.done)}{#if p.of}{` of ${count(p.of)}`}{/if}</td>
				<td class="note">
					{#if p.finished}done{#if p.of && p.of > p.done}{`, HCB counts ${count(p.of - p.done)} more than it lists`}{/if}{:else}<ProgressNote samples={p.samples} total={p.of} />{/if}
				</td>
			</tr>
		{/each}
		<tr>
			<th scope="row">Requests to HCB</th>
			<td class="meter"><div class="bar" role="meter" aria-label="Requests to HCB in the last 5 minutes" aria-valuenow={data.requests.recent} aria-valuemin={0} aria-valuemax={data.requests.max}><div style="width: {requestPct}%"></div></div></td>
			<td class="num">{count(data.requests.recent)} of {count(data.requests.max)}</td>
			<td class="note">in the last 5 minutes</td>
		</tr>
	</tbody>
</table>
<p class="muted small">
	{#if data.txns.feed}{count(data.txns.feed)} transactions are seen only in the activity feed, mostly spending from card grants.{/if}
	{#if data.txns.deleted}{count(data.txns.deleted)} more were removed by HCB.{/if}
	{count(data.extra.grants_linked)} of {count(data.extra.grants)} card grants are tied to their spending ({count(data.extra.grant_swipes)} transactions).
	{count(data.orgs.unlisted)} unlisted organizations found, {count(data.orgs.stale)} no longer public (transparency mode turned off){#if data.refs.length}, and org ids seen elsewhere: {data.refs.map((r) => `${count(r.count)} ${r.status}`).join(', ')}{/if}.
</p>

<h2>Server</h2>
<dl class="server">
	<div><dt>Memory</dt><dd>{mb(data.server.memory)}</dd></div>
	<div><dt>Running for</dt><dd>{short(data.server.uptime)}</dd></div>
	<div><dt>Newest activity</dt><dd>{#if data.newestActivity}<Ago at={data.newestActivity} serverNow={data.now} />{:else}None yet{/if}</dd></div>
</dl>

<h2>Queue</h2>
{#if queued || data.running.length}
	<table class="log">
		<tbody>
			{#each data.running as r}
				<tr><td>Running</td><td>{r.kind} <a href="/org/{r.slug}">{r.slug}</a></td><td class="muted">started <Ago at={r.started_at} serverNow={data.now} /></td></tr>
			{/each}
			{#each data.jobs as j}
				<tr><td>Queued</td><td>{count(j.count)} {j.kind}</td><td class="muted">priority {j.priority}</td></tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted">Nothing queued.</p>
{/if}

{#if data.failing.length}
	<h2>Retrying</h2>
	<table class="log">
		<tbody>
			{#each data.failing as f}
				<tr><td>{f.kind} <a href="/org/{f.slug}">{f.slug}</a></td><td>{f.attempts} attempts</td><td class="muted">{f.last_error}</td></tr>
			{/each}
		</tbody>
	</table>
{/if}

<h2>Schedules</h2>
<table class="log">
	<thead>
		<tr><th>Task</th><th>Last run</th><th>Next run</th><th>Result</th></tr>
	</thead>
	<tbody>
		{#each schedules as s (s.name)}
			<tr class:tone-bad={s.last_result?.startsWith('failed')}>
				<td>{s.label}</td>
				<td class="muted"><Ago at={s.last_run_at} serverNow={data.now} /></td>
				<td class:running={!!s.started_at} class:muted={!s.started_at}>{nextRun(s)}</td>
				<td>{s.last_result ?? ''}</td>
			</tr>
		{/each}
	</tbody>
</table>

<h2>Recent crawls</h2>
<table class="log">
	<thead>
		<tr><th>Organization</th><th>Finished</th><th class="right">Transactions</th><th class="right">Pages</th></tr>
	</thead>
	<tbody>
		{#each data.runs as r}
			<tr class:tone-bad={!!r.error}>
				<td><a href="/org/{r.slug}">{r.name}</a></td>
				<td class="muted"><Ago at={r.finished_at} serverNow={data.now} /></td>
				{#if r.error}
					<td colspan="2">Failed: {r.error}</td>
				{:else}
					<td class="right">{count(r.distinct_ids)}</td>
					<td class="right">{count(r.pages)}</td>
				{/if}
			</tr>
		{/each}
	</tbody>
</table>

<style>
	/* Counts here refresh every 10 seconds; same-width digits keep the text from shifting. */
	p,
	td,
	dd {
		font-variant-numeric: tabular-nums;
	}
	h2 {
		margin-top: 2rem;
	}
	.notice p,
	.notice ul {
		margin: 0.25rem 0;
	}
	.small {
		font-size: var(--fs-sm);
		max-width: 48rem;
	}
	/* Short rows read better packed to the left than spread over the page. */
	table {
		width: auto;
	}
	.meters th {
		text-align: left;
		font-size: inherit;
		font-weight: 400;
		color: var(--text);
		padding: 0.4rem 1.5rem 0.4rem 0;
		border: 0;
		white-space: nowrap;
	}
	.meters td {
		padding: 0.4rem 1.25rem 0.4rem 0;
		border: 0;
	}
	.meters th,
	.meters td {
		vertical-align: middle;
	}
	.meter {
		width: 14rem;
	}
	.bar {
		height: 6px;
		background: var(--border);
		border-radius: 3px;
		overflow: hidden;
	}
	.bar div {
		height: 100%;
		background: var(--accent-ink);
	}
	.num {
		text-align: left;
		white-space: nowrap;
	}
	.note {
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	.note :global(.note) {
		margin-left: 0;
	}
	.server {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 2.5rem;
		margin: 0;
	}
	.server dt {
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	.server dd {
		margin: 0.1rem 0 0;
		font-size: 1.1rem;
		font-weight: 600;
	}
	.log th {
		text-align: left;
		color: var(--muted);
		font-weight: 500;
		font-size: var(--fs-sm);
		padding: 0.3rem 1.25rem 0.3rem 0.6rem;
	}
	.log td {
		padding: 0.3rem 1.25rem 0.3rem 0.6rem;
	}
	.log .right {
		text-align: right;
	}
	.running {
		color: var(--accent-ink);
		font-weight: 600;
	}
	@media (max-width: 720px) {
		.meters,
		.meters tbody,
		.meters tr {
			display: block;
		}
		.meters tr {
			display: grid;
			grid-template-columns: 1fr auto;
			gap: 0.2rem 1rem;
			padding: 0.5rem 0;
		}
		.meters th,
		.meters td {
			padding: 0;
		}
		.meter {
			grid-column: 1 / -1;
			grid-row: 2;
			width: auto;
		}
		.note {
			grid-column: 1 / -1;
		}
		/* Wrapped rather than scrolled sideways, so nothing is out of reach of the keyboard. */
		.log td {
			overflow-wrap: anywhere;
		}
	}
</style>

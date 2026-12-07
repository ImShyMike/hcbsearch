<script lang="ts">
	import HeartPulse from '@lucide/svelte/icons/heart-pulse';
	import ListOrdered from '@lucide/svelte/icons/list-ordered';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import Clock from '@lucide/svelte/icons/clock';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import { refreshAll } from '$app/navigation';
	import { count } from '#lib/format.ts';
	import Ago from '#lib/components/Ago.svelte';
	import ProgressNote from '#lib/components/ProgressNote.svelte';
	import { addSample, type Sample } from '#lib/progress.ts';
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

	// Live updates: reload every 10s while the tab is visible and focused,
	// and right away when you come back to it.
	let paused = $state(false);
	$effect(() => {
		const active = () => document.visibilityState === 'visible' && document.hasFocus();
		let busy = false;
		const tick = async () => {
			paused = !active();
			if (busy || paused) return;
			busy = true;
			await refreshAll().finally(() => (busy = false));
		};
		const timer = setInterval(tick, 10_000);
		const blur = () => (paused = true);
		window.addEventListener('focus', tick);
		window.addEventListener('blur', blur);
		document.addEventListener('visibilitychange', tick);
		return () => {
			clearInterval(timer);
			window.removeEventListener('blur', blur);
			window.removeEventListener('focus', tick);
			document.removeEventListener('visibilitychange', tick);
		};
	});

	const queued = $derived(data.jobs.reduce((n, j) => n + j.count, 0));
	// One decimal below 10%, so early progress doesn't read as 0%.
	const percent = (n: number, of: number | null) => {
		const p = of ? Math.min(100, (n / of) * 100) : 0;
		return p < 10 ? Math.floor(p * 10) / 10 : Math.floor(p);
	};
	const pct = $derived(percent(data.orgs.crawled, data.orgs.total));
	const feedPct = $derived(percent(data.extra.activities, data.extra.feed_total));
	const recordsPct = $derived(percent(data.extra.objects_crawled, data.orgs.total));
</script>

<svelte:head><title>Status · HCB Search</title></svelte:head>

<div class="title">
	<h1><HeartPulse size={22} />Status</h1>
	<p class="muted">
		Updated <Ago at={data.now} serverNow={data.now} />{#if paused}, paused while this tab isn't focused{:else}, refreshes every 10 seconds{/if}
	</p>
</div>

<p>
	{count(data.orgs.crawled)} of {count(data.orgs.total)} organizations crawled ({pct}%),
	{count(data.txns.total)} transactions stored{#if data.txns.deleted}, plus {count(data.txns.deleted)} HCB has removed{/if}{#if data.txns.feed}, plus {count(data.txns.feed)} seen only in the activity feed (mostly card grant spending){/if}.
	{count(data.orgs.unlisted)} unlisted organizations found, {count(data.orgs.stale)} gone private.
	<ProgressNote samples={history.orgs} total={data.orgs.total} />
</p>
<div class="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
	<div style="width: {pct}%"></div>
</div>

<p>
	{count(data.extra.activities)}{#if data.extra.feed_total}{` of ${count(data.extra.feed_total)}`}{/if} activity feed events stored ({feedPct}%).
	<ProgressNote samples={history.feed} total={data.extra.feed_total} />
</p>
<div class="bar" role="progressbar" aria-valuenow={feedPct} aria-valuemin={0} aria-valuemax={100}>
	<div style="width: {feedPct}%"></div>
</div>

<p>
	Records fetched for {count(data.extra.objects_crawled)} of {count(data.orgs.total)} organizations ({recordsPct}%):
	{count(data.extra.records)} HCB records, {count(data.extra.cards)} of them cards.
	<ProgressNote samples={history.records} total={data.orgs.total} />
</p>
<div class="bar" role="progressbar" aria-valuenow={recordsPct} aria-valuemin={0} aria-valuemax={100}>
	<div style="width: {recordsPct}%"></div>
</div>

{#if data.htmlErrors.length}
	<div class="warn">
		<p><strong>Some HCB pages didn't parse in the last day.</strong> HCB may have changed a template.</p>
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

<p>
	{count(data.extra.payments)} payments from orgs' payments pages. {count(data.extra.grants)} card grants, {count(data.extra.grants_linked)}
	of them tied to their spending ({count(data.extra.grant_swipes)} swipes).
</p>

<h2><ListOrdered />Queue</h2>
{#if queued || data.running.length}
	<table>
		<tbody>
			{#each data.running as r}
				<tr><td>Running</td><td>{r.kind} {r.slug}</td><td class="muted">started <Ago at={r.started_at} serverNow={data.now} /></td></tr>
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
	<h2><RotateCw />Retrying</h2>
	<table>
		<tbody>
			{#each data.failing as f}
				<tr><td>{f.kind} {f.slug}</td><td>{f.attempts} attempts</td><td class="muted">{f.last_error}</td></tr>
			{/each}
		</tbody>
	</table>
{/if}

<h2><Clock />Schedules</h2>
<table>
	<tbody>
		{#each data.schedules as s}
			<tr><td>{s.name}</td><td class="muted"><Ago at={s.last_run_at} serverNow={data.now} /></td><td>{s.last_result ?? ''}</td></tr>
		{/each}
	</tbody>
</table>

<h2><ListChecks />Recent crawls</h2>
<table>
	<tbody>
		{#each data.runs as r}
			<tr>
				<td><a href="/org/{r.slug}">{r.slug}</a></td>
				<td class="muted"><Ago at={r.finished_at} serverNow={data.now} /></td>
				<td>{r.error ? `failed: ${r.error}` : `${count(r.distinct_ids)} ${r.distinct_ids === 1 ? 'transaction' : 'transactions'}, ${r.pages} ${r.pages === 1 ? 'page' : 'pages'}`}</td>
			</tr>
		{/each}
	</tbody>
</table>

{#if data.refs.length}
	<p class="muted">
		Org ids found outside the list: {data.refs.map((r) => `${count(r.count)} ${r.status}`).join(', ')}.
	</p>
{/if}

<style>
	.warn {
		margin: 1rem 0;
		padding: 0.5rem 0.75rem;
		background: #fff8e1;
		border: 1px solid #ecd58a;
		border-radius: 6px;
	}
	.warn p,
	.warn ul {
		margin: 0.25rem 0;
	}
	h1 {
		margin: 0 0 0.5rem;
		font-size: 1.5rem;
	}
	h2 {
		font-size: 1rem;
		margin: 1.5rem 0 0.4rem;
	}
	.title {
		display: flex;
		align-items: baseline;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.title p {
		margin: 0;
		font-size: 0.875rem;
	}
	.bar {
		height: 6px;
		background: var(--border);
		border-radius: 3px;
		max-width: 40rem;
		overflow: hidden;
	}
	.bar div {
		height: 100%;
		background: var(--accent-ink);
	}
	table {
		border-collapse: collapse;
	}
	td {
		padding: 0.25rem 1.25rem 0.25rem 0;
		border-bottom: 1px solid var(--border);
		vertical-align: top;
	}
	.muted {
		color: var(--muted);
	}
</style>

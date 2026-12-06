<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { count } from '#lib/format.ts';
	let { data } = $props();

	// Live updates: reload every 10s while the tab is visible and focused,
	// and right away when you come back to it.
	$effect(() => {
		const active = () => document.visibilityState === 'visible' && document.hasFocus();
		let busy = false;
		const tick = async () => {
			if (busy || !active()) return;
			busy = true;
			await refreshAll().finally(() => (busy = false));
		};
		const timer = setInterval(tick, 10_000);
		window.addEventListener('focus', tick);
		document.addEventListener('visibilitychange', tick);
		return () => {
			clearInterval(timer);
			window.removeEventListener('focus', tick);
			document.removeEventListener('visibilitychange', tick);
		};
	});

	// "8s ago" keeps counting in the browser. Times are measured on the server's
	// clock (data.now), carried forward by however long ago that data loaded.
	let now = $state(Date.now());
	$effect(() => {
		const serverNow = new Date(data.now).getTime();
		const loadedAt = Date.now();
		now = serverNow;
		const timer = setInterval(() => (now = serverNow + (Date.now() - loadedAt)), 1000);
		return () => clearInterval(timer);
	});

	const ago = (d: Date | null) => {
		if (!d) return 'never';
		const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
		if (s < 60) return `${s}s ago`;
		if (s < 3600) return `${Math.round(s / 60)}m ago`;
		return `${Math.round(s / 3600)}h ago`;
	};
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

<h1>Status</h1>

<p>
	{count(data.orgs.crawled)} of {count(data.orgs.total)} organizations crawled ({pct}%),
	{count(data.txns.total)} transactions stored{#if data.txns.deleted}, plus {count(data.txns.deleted)} HCB has removed{/if}.
	{count(data.orgs.unlisted)} unlisted organizations found, {count(data.orgs.stale)} gone private.
</p>
<div class="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
	<div style="width: {pct}%"></div>
</div>

<p>
	{count(data.extra.activities)}{#if data.extra.feed_total}{` of ${count(data.extra.feed_total)}`}{/if} activity feed events stored ({feedPct}%).
</p>
<div class="bar" role="progressbar" aria-valuenow={feedPct} aria-valuemin={0} aria-valuemax={100}>
	<div style="width: {feedPct}%"></div>
</div>

<p>
	Records fetched for {count(data.extra.objects_crawled)} of {count(data.orgs.total)} organizations ({recordsPct}%):
	{count(data.extra.records)} HCB records, {count(data.extra.cards)} of them cards.
</p>
<div class="bar" role="progressbar" aria-valuenow={recordsPct} aria-valuemin={0} aria-valuemax={100}>
	<div style="width: {recordsPct}%"></div>
</div>

<h2>Queue</h2>
{#if queued || data.running.length}
	<table>
		<tbody>
			{#each data.running as r}
				<tr><td>Running</td><td>{r.kind} {r.slug}</td><td class="muted">started {ago(r.started_at)}</td></tr>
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
	<table>
		<tbody>
			{#each data.failing as f}
				<tr><td>{f.kind} {f.slug}</td><td>{f.attempts} attempts</td><td class="muted">{f.last_error}</td></tr>
			{/each}
		</tbody>
	</table>
{/if}

<h2>Schedules</h2>
<table>
	<tbody>
		{#each data.schedules as s}
			<tr><td>{s.name}</td><td class="muted">{ago(s.last_run_at)}</td><td>{s.last_result ?? ''}</td></tr>
		{/each}
	</tbody>
</table>

<h2>Recent crawls</h2>
<table>
	<tbody>
		{#each data.runs as r}
			<tr>
				<td><a href="/org/{r.slug}">{r.slug}</a></td>
				<td class="muted">{ago(r.finished_at)}</td>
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
	h1 {
		margin: 0 0 0.5rem;
		font-size: 1.5rem;
	}
	h2 {
		font-size: 1rem;
		margin: 1.5rem 0 0.4rem;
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

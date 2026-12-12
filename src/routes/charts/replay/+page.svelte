<script lang="ts">
	// HCB growing over time, in the spirit of Gource. The data is about a megabyte, so it loads after the page.
	import { onMount } from 'svelte';
	import { version } from '$app/env';
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Replay from '#lib/components/Replay.svelte';
	import type { Replay as ReplayData } from '#lib/server/replay.ts';
	import { count } from '#lib/format.ts';

	let { data: page } = $props();
	const since = $derived(new Date(`${page.figures.start}T00:00:00Z`).getUTCFullYear());

	let data = $state<ReplayData | null>(null);
	let failed = $state(false);
	onMount(() => {
		// The build in the address, so a deploy never meets a copy the browser kept from the one before.
		fetch(`/api/replay?v=${version}`)
			.then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
			.then((d: ReplayData) => (data = d))
			.catch(() => (failed = true));
	});
</script>

<Meta title="HCB replay" description={`HCB's organizations and the people spending at them, day by day since ${since}.`} />

<PageHeader
	title="HCB replay"
	figures={[
		{ label: 'Organizations', value: count(page.figures.orgs) },
		{ label: 'People who spent', value: count(page.figures.people) },
		{ label: 'Transfers between orgs', value: count(page.figures.transfers) }
	]}
>
	<p class="lede">Each org shows up the day money first moved there. The moving dots are people spending.</p>
</PageHeader>
<ChartTabs />

{#if data}
	<Replay {data} />
{:else if failed}
	<p class="muted">The replay didn't load. Try reloading the page.</p>
{:else}
	<div class="loading" aria-busy="true">Loading the replay…</div>
{/if}

<style>
	.lede {
		color: var(--muted);
		margin: 0.6rem 0 0;
	}
	.loading {
		display: grid;
		place-items: center;
		height: min(70vh, 720px);
		min-height: 360px;
		border-radius: 8px;
		background: #161519;
		color: rgb(236 230 245 / 0.75);
		font-size: var(--fs-sm);
	}
</style>

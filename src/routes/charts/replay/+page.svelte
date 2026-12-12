<script lang="ts">
	// HCB growing over time, in the spirit of Gource. The data is about a megabyte, so it loads after the page.
	import { onMount } from 'svelte';
	import { version } from '$app/env';
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Replay from '#lib/components/Replay.svelte';
	import type { Replay as ReplayData } from '#lib/server/replay.ts';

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

<Meta title="HCB replay" description="Watch HCB grow: every organization and person spending money, day by day since 2020." />

<PageHeader title="HCB replay" />
<ChartTabs />
<p class="muted lede">
	Every organization appears the first time money moves there, on a branch for its category and country. People fly to the organization
	they spend at and fade out after three quiet weeks.
</p>

{#if data}
	<Replay {data} />
{:else if failed}
	<p class="muted">The replay didn't load. Try reloading the page.</p>
{:else}
	<div class="loading" aria-busy="true">Loading the replay…</div>
{/if}

<style>
	.lede {
		max-width: 46rem;
		margin: 0.25rem 0 1rem;
		font-size: var(--fs-sm);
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

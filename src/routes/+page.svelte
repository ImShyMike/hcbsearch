<script lang="ts">
	import SearchView from '#lib/components/SearchView.svelte';
	import ModeSearch from '#lib/components/ModeSearch.svelte';
	import SearchTabs from '#lib/components/SearchTabs.svelte';
	import { SEARCH_MODES } from '#lib/search/modes.ts';
	let { data } = $props();

	const q = $derived(data.result?.params.q ?? data.modeResult?.q ?? '');
	const title = $derived(
		[q, data.mode !== 'transactions' && SEARCH_MODES[data.mode].label, 'HCB Search'].filter(Boolean).join(' · ')
	);
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<SearchTabs mode={data.mode} {q} />
{#if data.modeResult}
	<ModeSearch result={data.modeResult} />
{:else if data.result}
	<SearchView result={data.result} base="/" />
{/if}

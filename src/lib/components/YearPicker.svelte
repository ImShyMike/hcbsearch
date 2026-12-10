<script lang="ts">
	// Picks what the per-day charts show: the last 12 months, or one calendar year.
	import Tabs from './Tabs.svelte';

	let { years, year, href }: { years: number[]; year: number | null; href: (year: number | null) => string } = $props();

	const tabs = $derived(
		[null, ...years].map((y) => ({ href: href(y), label: y === null ? 'Last 12 months' : String(y), current: y === year }))
	);
</script>

{#if years.length}
	<Tabs {tabs} label="Year" />
{/if}

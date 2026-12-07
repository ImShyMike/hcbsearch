<script lang="ts">
	import { MODE_ICONS } from '#lib/icons.ts';
	import { SEARCH_MODES, modeHref, type SearchMode } from '#lib/search/modes.ts';
	let { mode, q }: { mode: SearchMode; q: string } = $props();

	const modes = Object.entries(SEARCH_MODES) as [SearchMode, (typeof SEARCH_MODES)[SearchMode]][];
</script>

<nav class="tabs" aria-label="Search for">
	{#each modes as [key, m]}
		{@const I = MODE_ICONS[key]}
		{#if key === mode}<strong aria-current="page"><I class="ink" />{m.label}</strong>{:else}<a href={modeHref(key, q)}><I />{m.label}</a>{/if}
	{/each}
</nav>

<style>
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1.1rem;
		margin-bottom: 0.6rem;
		font-size: 0.9rem;
	}
</style>

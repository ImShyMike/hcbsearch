<script lang="ts">
	// First, previous, next and last page. The ends grey out instead of vanishing, so the buttons never move,
	// and the page keeps its scroll position, so they stay under the pointer while flipping through.
	import ChevronsLeft from '@lucide/svelte/icons/chevrons-left';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronsRight from '@lucide/svelte/icons/chevrons-right';
	import { count } from '#lib/format.ts';
	import { holdPlace } from '#lib/hold-place.ts';

	let { page, pages, href }: { page: number; pages: number; href: (page: number) => string } = $props();

	const steps = $derived([
		{ label: 'First', icon: ChevronsLeft, to: 1, on: page > 1, after: false },
		{ label: 'Previous', icon: ChevronLeft, to: page - 1, on: page > 1, after: false },
		{ label: 'Next', icon: ChevronRight, to: page + 1, on: page < pages, after: true },
		{ label: 'Last', icon: ChevronsRight, to: pages, on: page < pages, after: true }
	]);
</script>

{#snippet step(s: (typeof steps)[number])}
	{#if s.on}
		<a class="step" href={href(s.to)} data-sveltekit-reset="false" onclick={holdPlace} rel={s.label === 'Next' ? 'next' : s.label === 'Previous' ? 'prev' : undefined}
			>{#if !s.after}<s.icon />{/if}<span class="word">{s.label}</span>{#if s.after}<s.icon />{/if}</a
		>
	{:else}
		<span class="step off" aria-disabled="true">{#if !s.after}<s.icon />{/if}<span class="word">{s.label}</span>{#if s.after}<s.icon />{/if}</span>
	{/if}
{/snippet}

<nav class="pager" aria-label="Pages" data-hold="pager">
	{@render step(steps[0])}{@render step(steps[1])}
	<!-- As wide as its longest page number, so the buttons stay put from page 9 to 10. -->
	<span class="at" style:min-width="{`Page ${count(pages)} of ${count(pages)}`.length}ch">Page {count(page)} of {count(pages)}</span>
	{@render step(steps[2])}{@render step(steps[3])}
</nav>


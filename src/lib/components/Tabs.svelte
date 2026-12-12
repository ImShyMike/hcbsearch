<script lang="ts">
	import type { Component } from 'svelte';
	import { count as fmt } from '#lib/format.ts';

	export interface Tab {
		href: string;
		label: string;
		current: boolean;
		count?: number | null;
		icon?: Component<Record<string, unknown>>;
	}

	let { tabs, label }: { tabs: Tab[]; label: string } = $props();

	// On a narrow screen the tabs scroll sideways: fade the side that has more, and keep the current tab in view.
	let nav: HTMLElement;
	let more = $state({ left: false, right: false });

	function edges() {
		more = { left: nav.scrollLeft > 1, right: nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1 };
	}

	$effect(() => {
		if (!tabs.some((t) => t.current)) return;
		const cur = nav.querySelector<HTMLElement>('[aria-current]');
		if (cur && (cur.offsetLeft < nav.scrollLeft || cur.offsetLeft + cur.offsetWidth > nav.scrollLeft + nav.clientWidth))
			nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
		edges();
	});
</script>

<svelte:window onresize={edges} />

<nav class="tabs" class:more-left={more.left} class:more-right={more.right} aria-label={label} bind:this={nav} onscroll={edges}>
	{#each tabs as t (t.href)}
		<a href={t.href} aria-current={t.current ? 'page' : undefined} data-sveltekit-reset="false">
			{#if t.icon}<t.icon class={t.current ? 'ink' : ''} />{/if}<span class="steady" data-label={t.label}>{t.label}</span>{#if t.count != null}<span class="count">{fmt(t.count)}</span>{/if}
		</a>
	{/each}
</nav>

<style>
	.tabs {
		display: flex;
		gap: 1.5rem;
		/* The line under the row is drawn inside it, so the current tab's underline sits on top of it: the row
		   scrolls sideways and clips anything outside its box, and Firefox clipped an underline that hung over. */
		box-shadow: inset 0 -1px 0 var(--border);
		margin-bottom: 1.25rem;
		overflow-x: auto;
		overflow-y: hidden;
		scrollbar-width: thin;
		position: relative;
		--fade-left: 0px;
		--fade-right: 0px;
	}
	.more-left {
		--fade-left: 2.5rem;
	}
	.more-right {
		--fade-right: 2.5rem;
	}
	.more-left,
	.more-right {
		mask-image: linear-gradient(to right, transparent, #000 var(--fade-left), #000 calc(100% - var(--fade-right)), transparent);
	}
	a {
		display: inline-flex;
		align-items: center;
		padding: 0.55rem 0 0.5rem;
		border-bottom: 2px solid transparent;
		color: var(--muted);
		font-size: var(--fs-sm);
		white-space: nowrap;
		text-decoration: none;
	}
	a:hover {
		color: var(--text);
		border-bottom-color: var(--border-strong);
	}
	a[aria-current='page'] {
		color: var(--text);
		font-weight: 600;
		border-bottom-color: var(--accent-ink);
	}
	/* In a flex row the icon's vertical-align does nothing, so centering does the lining up. */
	a :global(.icon) {
		vertical-align: 0;
	}
	.count {
		margin-left: 0.4em;
		font-weight: 400;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
</style>

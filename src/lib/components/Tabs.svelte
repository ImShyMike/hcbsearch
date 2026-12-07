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
</script>

<nav class="tabs" aria-label={label}>
	{#each tabs as t (t.href)}
		<a href={t.href} aria-current={t.current ? 'page' : undefined} data-sveltekit-noscroll>
			{#if t.icon}<t.icon class={t.current ? 'ink' : ''} />{/if}<span class="steady" data-label={t.label}>{t.label}</span>{#if t.count != null}<span class="count">{fmt(t.count)}</span>{/if}
		</a>
	{/each}
</nav>

<style>
	.tabs {
		display: flex;
		gap: 1.5rem;
		border-bottom: 1px solid var(--border);
		margin-bottom: 1.25rem;
		overflow-x: auto;
		overflow-y: hidden;
		scrollbar-width: thin;
	}
	a {
		display: inline-flex;
		align-items: center;
		padding: 0.55rem 0 0.5rem;
		margin-bottom: -1px;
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

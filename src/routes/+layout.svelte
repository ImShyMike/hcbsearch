<script lang="ts">
	import '../app.css';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import { setLucideProps } from '@lucide/svelte/context';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import { PAGE_ICONS } from '#lib/icons.ts';
	let { data, children } = $props();

	setLucideProps({ size: 16, strokeWidth: 1.75, class: 'icon' });
	const links = [
		{ href: '/feed', label: 'Feed' },
		{ href: '/graph', label: 'Money between orgs' },
		{ href: '/stats', label: 'Stats' },
		{ href: '/status', label: 'Status' }
	];
</script>

<header>
	<a href="/" class="name">HCB Search</a>
	<span class="note">Public Hack Club organizations on HCB</span>
	{#each links as l (l.href)}
		{@const I = PAGE_ICONS[l.href]}
		<a href={l.href} class="status"><I />{l.label}</a>
	{/each}
	<CommandPalette />
</header>
{#if data.stale.length}
	<p class="stale"><TriangleAlert />{data.stale.join(' and ')} may be out of date. <a href="/status">Status</a></p>
{/if}
<main>
	{@render children()}
</main>

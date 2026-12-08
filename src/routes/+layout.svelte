<script lang="ts">
	import '../app.css';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import { setLucideProps } from '@lucide/svelte/context';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { count } from '#lib/format.ts';
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import Monitor from '@lucide/svelte/icons/monitor';
	import { THEMES, initTheme, setTheme, theme } from '#lib/theme.svelte.ts';
	let { data, children } = $props();

	setLucideProps({ size: 16, strokeWidth: 1.75, class: 'icon' });
	// The header button steps through the themes: system, light, dark, then system again.
	const at = $derived(THEMES.findIndex((t) => t.value === theme.choice));
	const current = $derived(THEMES[at]);
	const next = $derived(THEMES[(at + 1) % THEMES.length]);

	// On phones the links scroll sideways, so bring the current page's into view.
	let nav: HTMLElement | undefined = $state();
	afterNavigate(() => {
		if (nav && nav.scrollWidth > nav.clientWidth) nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	});

	const links = [
		{ href: '/feed', label: 'Feed' },
		{ href: '/merchants', label: 'Merchants' },
		{ href: '/graph', label: 'Graph' },
		{ href: '/rankings', label: 'Rankings' },
		{ href: '/stats', label: 'Stats' }
	];
	// A merchant's own page sits under /merchant/, next to the list at /merchants.
	const here = (href: string) =>
		page.url.pathname === href ||
		page.url.pathname.startsWith(href + '/') ||
		(href === '/merchants' && page.url.pathname.startsWith('/merchant/'));
	onMount(initTheme);
</script>

<a class="skip" href="#content">Skip to content</a>
<header class="site">
	<div class="bar">
		<a href="/" class="brand">HCB Search</a>
		<span class="tagline">{count(data.totals.orgs)} organizations · {count(data.totals.txns)} transactions</span>
		<nav aria-label="Site" bind:this={nav}>
			{#each links as l (l.href)}
				<a href={l.href} aria-current={here(l.href) ? 'page' : undefined}><span class="steady" data-label={l.label}>{l.label}</span></a>
			{/each}
		</nav>
		<CommandPalette />
		<button type="button" class="flip" aria-label="{current.label} theme, switch to {next.label}" title="{current.label} theme" onclick={() => setTheme(next.value)}>
			<!-- All three are in the HTML; CSS shows the saved theme's from the first paint (see app.html). -->
			<Monitor size={16} class="theme-system" /><Sun size={16} class="theme-light" /><Moon size={16} class="theme-dark" />
		</button>
	</div>
</header>
{#if data.stale.length}
	<p class="stale"><TriangleAlert />{data.stale.join(' and ')} may be out of date. <a href="/status">Status</a></p>
{/if}
<main id="content" class:wide={page.url.pathname === '/graph'}>
	{@render children()}
</main>
<footer class="site">
	<div class="bar">
		<span>Not affiliated with <a href="https://hcb.hackclub.com" rel="noopener" target="_blank">HCB<ExternalLink class="after" size={13} /></a>.</span>
		<div class="end">
			<a href="/mcp">MCP</a>
			<a href="/status">Status</a>
		</div>
	</div>
</footer>

<style>
	.skip {
		position: absolute;
		left: 0.5rem;
		top: -3rem;
		padding: 0.4rem 0.75rem;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		z-index: 10;
	}
	.skip:focus {
		top: 0.5rem;
	}
	header.site {
		background: var(--surface);
		border-bottom: 1px solid var(--border);
	}
	.bar {
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: 1.25rem;
		max-width: var(--width);
		margin: 0 auto;
		padding: 0.7rem 1.5rem;
	}
	.brand {
		font-weight: 600;
		font-size: var(--fs-md);
		color: var(--text);
		white-space: nowrap;
		text-decoration: none;
	}
	.tagline {
		color: var(--muted);
		font-size: var(--fs-sm);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
	nav {
		display: flex;
		gap: 1.1rem;
		margin-left: auto;
	}
	nav a {
		color: var(--muted);
		font-size: var(--fs-sm);
		padding: 0.25rem 0;
		border-bottom: 2px solid transparent;
		text-decoration: none;
	}
	nav a:hover {
		color: var(--text);
	}
	.flip {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 2rem;
		height: 2rem;
		margin-left: -0.75rem;
		padding: 0;
		border: 0;
		border-radius: 6px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	/* Icons carry a right margin for sitting before text; alone, it would pull this one off center. */
	.flip :global(.icon) {
		display: none;
		margin: 0;
	}
	:global(html:not([data-theme])) .flip :global(.theme-system),
	:global(html[data-theme='light']) .flip :global(.theme-light),
	:global(html[data-theme='dark']) .flip :global(.theme-dark) {
		display: block;
	}
	.flip:hover {
		color: var(--text);
		background: var(--hover);
	}
	nav a[aria-current='page'] {
		color: var(--text);
		font-weight: 600;
		border-bottom-color: var(--accent-ink);
	}
	.stale {
		margin: 0;
		padding: 0.4rem 1.5rem;
		font-size: var(--fs-sm);
		background: var(--warn-bg);
		border-bottom: 1px solid var(--warn-border);
		text-align: center;
	}
	footer.site {
		border-top: 1px solid var(--border);
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	footer .bar {
		justify-content: space-between;
		padding-block: 1rem;
	}
	footer .bar > span a {
		text-decoration: underline;
	}
	.end {
		display: flex;
		align-items: center;
		gap: 1.5rem;
	}
	@media (max-width: 720px) {
		.bar {
			gap: 0.9rem;
			padding-inline: 1rem;
		}
		.tagline {
			display: none;
		}
		footer .bar {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.4rem;
		}
	}
	/* Small phones: the links scroll before the page does. */
	@media (max-width: 480px) {
		.bar {
			gap: 0.75rem;
		}
		nav {
			gap: 0.8rem;
			min-width: 0;
			overflow-x: auto;
			scrollbar-width: none;
		}
	}
</style>

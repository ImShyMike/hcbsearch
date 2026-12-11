<script lang="ts">
	import '../app.css';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import TimeCard from '#lib/components/TimeCard.svelte';
	import { setLucideProps } from '@lucide/svelte/context';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { onMount } from 'svelte';
	import { navigating, page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { count } from '#lib/format.ts';
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import Monitor from '@lucide/svelte/icons/monitor';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import X from '@lucide/svelte/icons/x';
	import { THEMES, initTheme, setTheme, theme } from '#lib/theme.svelte.ts';
	import { HOME_ICON, PAGE_ICONS } from '#lib/icons.ts';
	import { restorePlace } from '#lib/hold-place.ts';
	let { data, children } = $props();

	setLucideProps({ size: 16, strokeWidth: 1.75, class: 'icon' });
	// The header button steps through the themes: system, light, dark, then system again.
	const at = $derived(THEMES.findIndex((t) => t.value === theme.choice));
	const current = $derived(THEMES[at]);
	const next = $derived(THEMES[(at + 1) % THEMES.length]);

	// On phones the links fold into a menu, which closes once a page opens.
	let menuOpen = $state(false);
	afterNavigate(() => {
		menuOpen = false;
		restorePlace();
	});

	// Home only shows in the phone menu; elsewhere the site name links there.
	const links = [
		{ href: '/', label: 'Home', phone: true },
		{ href: '/?mode=transactions', label: 'Browse' },
		{ href: '/feed', label: 'Feed' },
		{ href: '/rankings', label: 'Rankings' },
		{ href: '/stats', label: 'Stats' },
		{ href: '/merchants', label: 'Merchants' },
		{ href: '/transfers', label: 'Charts' }
	];
	function here(href: string) {
		const path = page.url.pathname;
		// Searches are on / too, so only the bare front page counts as Home, and any search or list is Browse.
		if (href === '/') return path === '/' && !page.url.search;
		if (href.startsWith('/?')) return path === '/' && !!page.url.search;
		// A merchant's own page sits under /merchant/, next to the list at /merchants. Charts opens on the transfers chart, and the others sit under /charts/.
		if (href === '/transfers' && path.startsWith('/charts/')) return true;
		return path === href || path.startsWith(href + '/') || (href === '/merchants' && path.startsWith('/merchant/'));
	}
	onMount(initTheme);

	// A bar along the top once a page takes a moment to load, so a slow tap doesn't look ignored.
	let slow = $state(false);
	$effect(() => {
		if (!navigating.to) {
			slow = false;
			return;
		}
		const timer = setTimeout(() => (slow = true), 150);
		return () => clearTimeout(timer);
	});
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (menuOpen = false)} />
{#if slow}<div class="loading" aria-hidden="true"></div>{/if}
<a class="skip" href="#content">Skip to content</a>
<header class="site">
	<div class="bar">
		<a href="/" class="brand"><img src="/favicon.svg" alt="" width="22" height="22" />HCB Search</a>
		<span class="tagline">{count(data.totals.orgs)} organizations · {count(data.totals.txns)} transactions</span>
		<nav aria-label="Site" id="site-nav" class:open={menuOpen}>
			{#each links as l (l.href)}
				{@const Icon = l.href === '/' ? HOME_ICON : PAGE_ICONS[l.href]}
				<a href={l.href} class:phone={l.phone} aria-current={here(l.href) ? 'page' : undefined}
					>{#if Icon}<Icon size={18} class="icon nav-icon" />{/if}<span class="steady" data-label={l.label}>{l.label}</span></a
				>
			{/each}
		</nav>
		<CommandPalette />
		<button type="button" class="flip" aria-label="{current.label} theme, switch to {next.label}" title="{current.label} theme" onclick={() => setTheme(next.value)}>
			<!-- All three are in the HTML; CSS shows the saved theme's from the first paint (see app.html). -->
			<Monitor size={16} class="theme-system" /><Sun size={16} class="theme-light" /><Moon size={16} class="theme-dark" />
		</button>
		<button type="button" class="menu" aria-label="Menu" aria-expanded={menuOpen} aria-controls="site-nav" onclick={() => (menuOpen = !menuOpen)}>
			{#if menuOpen}<X size={18} />{:else}<MenuIcon size={18} />{/if}
		</button>
	</div>
</header>
{#if data.stale.length}
	<p class="stale"><TriangleAlert />{data.stale.join(' and ')} may be out of date. <a href="/status">Status</a></p>
{/if}
<main id="content">
	{@render children()}
</main>
<TimeCard />
<footer class="site">
	<div class="bar">
		<span
			>Not affiliated with <a href="https://hcb.hackclub.com" rel="noopener" target="_blank">HCB<ExternalLink class="after" size={13} /></a>. Merchant
			icons from Hack Club's <a href="https://github.com/hackclub/yellow_pages" rel="noopener" target="_blank"
				>yellow_pages<ExternalLink class="after" size={13} /></a
			>.</span
		>
		<div class="end">
			<a href="/mcp">MCP</a>
			<a href="/status">Status</a>
			<a href="https://github.com/ImShyMike/hcbsearch" rel="noopener" target="_blank">GitHub<ExternalLink class="after" size={13} /></a>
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
		position: relative;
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
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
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
	nav a.phone {
		display: none;
	}
	/* Icons only show in the phone menu. */
	nav :global(.nav-icon) {
		display: none;
	}
	.flip,
	.menu {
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
	/* Icons carry a right margin for sitting before text; alone, it would pull these off center. */
	.flip :global(.icon),
	.menu :global(.icon) {
		margin: 0;
	}
	.flip :global(.icon) {
		display: none;
	}
	.menu {
		display: none;
	}
	:global(html:not([data-theme])) .flip :global(.theme-system),
	:global(html[data-theme='light']) .flip :global(.theme-light),
	:global(html[data-theme='dark']) .flip :global(.theme-dark) {
		display: block;
	}
	.flip:hover,
	.menu:hover {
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
		flex-wrap: wrap;
		justify-content: space-between;
		row-gap: 0.4rem;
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
	.loading {
		position: fixed;
		inset: 0 0 auto;
		z-index: 50;
		height: 2px;
		background: var(--accent-ink);
		transform-origin: left;
		animation: load 8s cubic-bezier(0.1, 0.7, 0.2, 1) forwards;
	}
	@keyframes load {
		from {
			transform: scaleX(0.05);
		}
		to {
			transform: scaleX(0.92);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.loading {
			animation: none;
			transform: none;
			opacity: 0.6;
		}
	}
	/* Too narrow for the counts to fit whole next to the links. */
	@media (max-width: 1220px) {
		.tagline {
			display: none;
		}
	}
	@media (max-width: 720px) {
		.bar {
			gap: 0.9rem;
			padding-inline: 1rem;
		}
	}
	/* Phones: the links move into a menu under the header. */
	@media (max-width: 600px) {
		.brand {
			margin-right: auto;
		}
		/* The search box fills the bar here, so it needs the full gap before the theme button. */
		.flip {
			margin-left: -0.25rem;
		}
		.menu {
			display: grid;
		}
		nav {
			display: none;
			position: absolute;
			top: 100%;
			left: 0;
			right: 0;
			z-index: 20;
			flex-direction: column;
			gap: 0;
			margin: 0;
			padding: 0.25rem 1rem 0.5rem;
			background: var(--surface);
			border-bottom: 1px solid var(--border);
			box-shadow: 0 6px 12px rgb(0 0 0 / 0.08);
		}
		nav.open {
			display: flex;
		}
		nav a.phone {
			display: flex;
		}
		nav a {
			display: flex;
			align-items: center;
			gap: 0.65rem;
			padding: 0.7rem 0.75rem;
			font-size: var(--fs-md);
			border-bottom: 1px solid var(--border);
		}
		nav a:last-child {
			border-bottom: 0;
		}
		nav :global(.nav-icon) {
			display: block;
			flex-shrink: 0;
			color: var(--muted);
		}
		nav a[aria-current='page'] :global(.nav-icon) {
			color: var(--accent-ink);
		}
		nav a[aria-current='page'] {
			border-bottom-color: var(--border);
			box-shadow: inset 3px 0 var(--accent-ink);
		}
	}
</style>

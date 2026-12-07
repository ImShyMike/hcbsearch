<script lang="ts">
	import '../app.css';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import { setLucideProps } from '@lucide/svelte/context';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { count } from '#lib/format.ts';
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import Monitor from '@lucide/svelte/icons/monitor';
	import { THEMES, initTheme, isDark, setTheme, theme } from '#lib/theme.svelte.ts';
	let { data, children } = $props();

	setLucideProps({ size: 16, strokeWidth: 1.75, class: 'icon' });
	const THEME_ICONS = { system: Monitor, light: Sun, dark: Moon };

	const links = [
		{ href: '/feed', label: 'Feed' },
		{ href: '/merchants', label: 'Merchants' },
		{ href: '/graph', label: 'Graph' },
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
		<nav aria-label="Site">
			{#each links as l (l.href)}
				<a href={l.href} aria-current={here(l.href) ? 'page' : undefined}><span class="steady" data-label={l.label}>{l.label}</span></a>
			{/each}
		</nav>
		<CommandPalette />
		<button
			type="button"
			class="flip"
			aria-label={isDark() ? 'Switch to light theme' : 'Switch to dark theme'}
			title={isDark() ? 'Light theme' : 'Dark theme'}
			onclick={() => setTheme(isDark() ? 'light' : 'dark')}
		>
			{#if isDark()}<Sun size={16} />{:else}<Moon size={16} />{/if}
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
			<div class="theme" role="group" aria-label="Theme">
				{#each THEMES as t (t.value)}
					{@const Icon = THEME_ICONS[t.value]}
					<button type="button" aria-pressed={theme.choice === t.value} onclick={() => setTheme(t.value)}><Icon size={14} />{t.label}</button>
				{/each}
			</div>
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
	.end {
		display: flex;
		align-items: center;
		gap: 1.5rem;
	}
	.theme {
		display: inline-flex;
		gap: 2px;
		padding: 2px;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
	}
	.theme button {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font: inherit;
		padding: 0.2rem 0.55rem;
		border: 0;
		border-radius: 4px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.theme button:hover {
		color: var(--text);
		background: var(--hover);
	}
	.theme button[aria-pressed='true'] {
		color: var(--on-accent);
		background: var(--accent);
	}
	@media (pointer: coarse) {
		.theme button {
			padding-block: 0.5rem;
		}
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
	/* Small phones: the footer's theme switch stands in for the button, and the links scroll before the page does. */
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
		header .flip {
			display: none;
		}
	}
</style>

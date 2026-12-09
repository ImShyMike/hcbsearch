<script lang="ts" module>
	import { page } from '$app/state';

	/** The charts can be shown like the site's other pages (?look=page) or filling the screen, to compare the two. */
	export const pageLook = () => page.url.searchParams.get('look') === 'page';
</script>

<script lang="ts">
	// The big site-wide charts, one page each.
	import Tabs from './Tabs.svelte';

	const CHARTS = [
		{ href: '/transfers', label: 'Transfers' },
		{ href: '/charts/people', label: 'People' },
		{ href: '/charts/grants', label: 'Grant money' }
	];
	const tabs = $derived(CHARTS.map((c) => ({ ...c, href: pageLook() ? `${c.href}?look=page` : c.href, current: page.url.pathname === c.href })));
	const other = $derived.by(() => {
		const url = new URL(page.url.href);
		if (pageLook()) url.searchParams.delete('look');
		else url.searchParams.set('look', 'page');
		return url.pathname + url.search;
	});
</script>

<div class="chart-tabs">
	<Tabs {tabs} label="Charts" />
	<a class="look" href={other} data-sveltekit-reload>{pageLook() ? 'Full screen look' : 'Page look'}</a>
</div>

<style>
	.chart-tabs {
		position: relative;
	}
	.look {
		position: absolute;
		right: 0;
		top: 0.45rem;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.look:hover {
		color: var(--accent-ink);
	}
</style>

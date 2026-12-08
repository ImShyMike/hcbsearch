<script lang="ts">
	// The big site-wide charts, one page each.
	import { page } from '$app/state';
	import Tabs from './Tabs.svelte';

	const CHARTS = [
		{ href: '/transfers', label: 'Transfers' },
		{ href: '/charts/people', label: 'People' },
		{ href: '/charts/grants', label: 'Grant money' },
		{ href: '/charts/family', label: 'Family tree' },
		{ href: '/charts/time', label: 'When' }
	];
	const tabs = $derived(CHARTS.map((c) => ({ ...c, current: page.url.pathname === c.href })));
</script>

<Tabs {tabs} label="Charts" />

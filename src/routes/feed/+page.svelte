<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import ChevronsLeft from '@lucide/svelte/icons/chevrons-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { holdPlace } from '#lib/hold-place.ts';
	import { ACTIVITY_GROUPS, type ActivityGroup } from '#lib/activity.ts';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Tabs from '#lib/components/Tabs.svelte';
	import FeedTable from '#lib/components/FeedTable.svelte';
	import { GROUP_ICONS } from '#lib/icons.ts';
	let { data } = $props();

	const groups = Object.entries(ACTIVITY_GROUPS) as [ActivityGroup, (typeof ACTIVITY_GROUPS)[ActivityGroup]][];
	const href = (kind: string | null, before: string | null = null) => {
		const q = new URLSearchParams();
		if (kind) q.set('kind', kind);
		if (before) q.set('before', before);
		const s = q.toString();
		return s ? `/feed?${s}` : '/feed';
	};
	const tabs = $derived([
		{ href: href(null), label: 'All', current: !data.kind },
		...groups.map(([key, g]) => ({ href: href(key), label: g.label, current: data.kind === key, icon: GROUP_ICONS[key] }))
	]);
</script>

<Meta title="Feed" description="The newest public transactions and activity on HCB, as they come in." image="/og/page/feed" index={false} />

<PageHeader title="Feed">
	{#snippet facts()}
		What's happening in public organizations, newest first. HCB's activity history starts in May 2024.
		<a href="/?mode=activity">Search it</a> by person, organization or date.
	{/snippet}
</PageHeader>

<Tabs {tabs} label="Kind of event" />

{#if data.rows.length}
	<FeedTable rows={data.rows} />
{:else}
	<p class="empty">Nothing here yet.</p>
{/if}

<nav class="pager" aria-label="Pages" data-hold="pager">
	{#if data.paged}<a class="step" href={href(data.kind)} data-sveltekit-reset="false" onclick={holdPlace}><ChevronsLeft />Newest</a>{/if}
	{#if data.next}<a class="step" href={href(data.kind, data.next)} data-sveltekit-reset="false" rel="next" onclick={holdPlace}>Older<ChevronRight /></a>{/if}
</nav>

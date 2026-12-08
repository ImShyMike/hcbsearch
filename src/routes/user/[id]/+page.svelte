<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Tabs from '#lib/components/Tabs.svelte';
	import ActivityCalendar from '#lib/components/ActivityCalendar.svelte';
	import SearchView from '#lib/components/SearchView.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import GrantTable from '#lib/components/GrantTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import { count, money } from '#lib/format.ts';
	let { data } = $props();
	const user = $derived(data.user);
	const name = $derived(user.full_name ?? user.id);

	const figures = $derived([
		{ label: 'Transactions', value: count(data.stats.txns) },
		{ label: 'Spent', value: money(data.stats.spent) }
	]);
	const tabHref = (tab: string) => (tab === 'transactions' ? `/user/${user.id}` : `/user/${user.id}?tab=${tab}`);
	const tabs = $derived(
		[
			{ key: 'transactions', label: 'Transactions', count: data.stats.txns, show: true },
			{ key: 'cards', label: 'Cards', count: data.cards.length, show: data.cards.length > 0 },
			{ key: 'grants', label: 'Card grants', count: data.grants.length, show: data.grants.length > 0 },
			{ key: 'activity', label: 'Activity', count: null, show: data.activity.length > 0 }
		]
			.filter((t) => t.show || t.key === data.tab)
			.map((t) => ({ href: tabHref(t.key), label: t.label, count: t.count, current: t.key === data.tab }))
	);
</script>

<!-- Shareable, but kept out of search engines so nobody is found by name. -->
<Meta title={name} image="/og/user/{user.id}" index={false} />

<PageHeader
	title={name}
	crumbs={[{ href: '/?mode=users', label: 'Users' }]}
	image={user.photo}
	round
	badge={user.admin ? 'HCB admin' : user.auditor ? 'HCB auditor' : null}
	{figures}
>
	{#snippet facts()}
		{#if data.orgs.length}
			Member of
			{#each data.orgs as o, i (o.slug)}<a href="/org/{o.slug}">{o.name}</a>{i < data.orgs.length - 1 ? ', ' : ''}{/each}
		{/if}
	{/snippet}
</PageHeader>

<Tabs {tabs} label="{name} sections" />

{#if data.tab === 'transactions' && data.result}
	{#if data.days?.days.length}
		<ActivityCalendar days={data.days.days} end={data.days.end} href={(d) => `/user/${user.id}?q=${encodeURIComponent(`on:${d}`)}`} />
	{/if}
	<SearchView result={data.result} base="/user/{user.id}" placeholder="Search {user.full_name ?? 'this user'}'s transactions" hide={['user']} />
{:else if data.tab === 'cards'}
	<RecordTable rows={data.cards} showOrg />
{:else if data.tab === 'grants'}
	<GrantTable rows={data.grants} showOrg />
{:else if data.tab === 'activity'}
	<p class="muted">The 30 newest events.</p>
	<ActivityList rows={data.activity} show={['org', 'txn']} />
{/if}

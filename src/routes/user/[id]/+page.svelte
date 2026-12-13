<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Tabs from '#lib/components/Tabs.svelte';
	import ActivityCalendar from '#lib/components/ActivityCalendar.svelte';
	import YearPicker from '#lib/components/YearPicker.svelte';
	import FlowChart from '#lib/components/FlowChart.svelte';
	import SpendTreemap from '#lib/components/SpendTreemap.svelte';
	import { filterToken, flowQuery } from '#lib/search/query.ts';
	import SearchView from '#lib/components/SearchView.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import GrantTable from '#lib/components/GrantTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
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
			{ key: 'charts', label: 'Charts', count: null, show: data.stats.txns > 0 },
			{ key: 'cards', label: 'Cards', count: data.cards.total, show: data.cards.total > 0 },
			{ key: 'grants', label: 'Card grants', count: data.grants.total, show: data.grants.total > 0 },
			{ key: 'orgs', label: 'Organizations', count: data.orgs.length, show: data.orgs.length > 0 },
			{ key: 'activity', label: 'Activity', count: data.activity.total, show: data.activity.total > 0 }
		]
			.filter((t) => t.show || t.key === data.tab)
			.map((t) => ({ href: tabHref(t.key), label: t.label, count: t.count, current: t.key === data.tab }))
	);
</script>

<!-- Page links under a tab's list. Page 1 keeps the tab's plain address. -->
{#snippet pager(list: { page: number; pages: number })}
	{#if list.pages > 1}<Pager page={list.page} pages={list.pages} href={(p) => (p > 1 ? `${tabHref(data.tab)}&page=${p}` : tabHref(data.tab))} />{/if}
{/snippet}

<!-- Shareable, but kept out of search engines so nobody is found by name. -->
<Meta title={name} image="/og/user/{user.id}" index={false} />

<PageHeader
	title={name}
	crumbs={[{ href: '/?mode=users', label: 'Users' }]}
	image={user.photo}
	round
	badge={user.admin ? 'HCB admin' : user.auditor ? 'HCB auditor' : null}
	{figures}
/>

<Tabs {tabs} label="{name} sections" />

{#if data.tab === 'transactions' && data.result}
	<SearchView result={data.result} base="/user/{user.id}" placeholder="Search {user.full_name ?? 'this user'}'s transactions" hide={['user']} />
{:else if data.tab === 'charts' && data.flows}
	<p class="muted"><a href="/charts/people?u={user.id}">See {user.full_name ?? 'them'} in the people network</a></p>
	<h2>Where the money comes from and goes</h2>
	<FlowChart
		inflows={data.flows.in}
		outflows={data.flows.out}
		center={name}
		source="user={user.id}"
		href={(type, side) => `/user/${user.id}?q=${encodeURIComponent(flowQuery(type, side))}`}
	/>
	{#if data.spend?.merchants.length}
		<h2>Card spending by merchant</h2>
		<SpendTreemap {...data.spend} href={(n) => `/user/${user.id}?q=${encodeURIComponent(filterToken('merchant', n))}`} />
	{/if}
	{#if data.days?.days.length}
		<YearPicker years={data.days.years} year={data.days.year} href={(y) => `/user/${user.id}?tab=charts${y ? `&year=${y}` : ''}`} />
		<h2>Transactions per day</h2>
		<ActivityCalendar days={data.days.days} start={data.days.start} end={data.days.end} href={(d) => `/user/${user.id}?q=${encodeURIComponent(`on:${d}`)}`} />
		<h2>Money in and out per day</h2>
		<ActivityCalendar money days={data.days.days} start={data.days.start} end={data.days.end} href={(d) => `/user/${user.id}?q=${encodeURIComponent(`on:${d}`)}`} />
	{/if}
{:else if data.tab === 'cards'}
	<RecordTable rows={data.cards.rows} showOrg />
	{@render pager(data.cards)}
{:else if data.tab === 'grants'}
	<GrantTable rows={data.grants.rows} showOrg />
	{@render pager(data.grants)}
{:else if data.tab === 'orgs'}
	<ul class="orgs">
		{#each data.orgs as o (o.slug)}
			<li>
				<a href="/org/{o.slug}" title={o.name}><Avatar src={o.logo} name={o.name} kind="org" size={24} /><span class="name">{o.name}</span></a>
				{#if o.created}<span class="badge">Creator</span>{/if}
			</li>
		{/each}
	</ul>
{:else if data.tab === 'activity'}
	<ActivityList rows={data.activity.rows} show={['org', 'txn']} />
	{@render pager(data.activity)}
{/if}

<style>
	/* A grid, not columns, so rows line up across. Names stay on one line so every row is the same height. */
	.orgs {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
		column-gap: 2rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.orgs li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.3rem 0;
		border-bottom: 1px solid var(--border);
	}
	.orgs a {
		display: flex;
		align-items: center;
		min-width: 0;
	}
	.orgs .badge {
		flex-shrink: 0;
	}
	.orgs .name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>

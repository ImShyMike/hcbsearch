<script lang="ts">
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Gift from '@lucide/svelte/icons/gift';
	import Activity from '@lucide/svelte/icons/activity';
	import Building from '@lucide/svelte/icons/building';
	import SearchView from '#lib/components/SearchView.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import GrantTable from '#lib/components/GrantTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	let { data } = $props();
	const user = $derived(data.user);
</script>

<svelte:head><title>{user.full_name ?? user.id} · HCB Search</title></svelte:head>

<div class="head">
	{#if user.photo}<img src={user.photo} alt="" width="48" height="48" />{/if}
	<div>
		<h1>{user.full_name ?? user.id}</h1>
		{#if data.orgs.length}
			<p class="orgs">
				<Building />Member of
				{#each data.orgs as o, i}<a href="/org/{o.slug}">{o.name}</a>{i < data.orgs.length - 1 ? ', ' : ''}{/each}
			</p>
		{/if}
	</div>
</div>

{#if data.cards.length}
	<details class="more">
		<summary><CreditCard />{data.cards.length} {data.cards.length === 1 ? 'card' : 'cards'}</summary>
		<RecordTable rows={data.cards} showOrg />
	</details>
{/if}
{#if data.grants.length}
	<details class="more">
		<summary><Gift />{data.grants.length} card {data.grants.length === 1 ? 'grant' : 'grants'}</summary>
		<GrantTable rows={data.grants} showOrg />
	</details>
{/if}
{#if data.activity.length}
	<details class="more">
		<summary><Activity />Recent activity</summary>
		<ActivityList rows={data.activity} show={['org', 'txn']} />
	</details>
{/if}

<SearchView result={data.result} base="/user/{user.id}" placeholder="Search {user.full_name ?? 'this user'}'s transactions" hide={['user']} />

<style>
	.head {
		display: flex;
		gap: 1rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	img {
		border-radius: 50%;
	}
	h1 {
		margin: 0;
		font-size: 1.5rem;
	}
	.orgs {
		margin: 0.15rem 0 0;
		color: var(--muted);
	}
	.more {
		margin-bottom: 1rem;
	}
	.more summary {
		cursor: pointer;
		width: fit-content;
		color: var(--muted);
	}
</style>

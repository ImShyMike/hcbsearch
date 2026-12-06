<script lang="ts">
	import SearchView from '#lib/components/SearchView.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import { categoryLabel, count, hcbOrgUrl, money } from '#lib/format.ts';
	let { data } = $props();
	const org = $derived(data.org);
</script>

<svelte:head><title>{org.name} · HCB Search</title></svelte:head>

<div class="head">
	{#if org.logo}<img src={org.logo} alt="" width="56" height="56" />{/if}
	<div>
		<h1>{org.name}</h1>
		<p class="facts">
			{#if org.category}{categoryLabel(org.category)} · {/if}
			{#if org.balance_cents !== null}Balance {money(org.balance_cents)} · {/if}
			{#if org.total_raised_cents !== null}Raised {money(org.total_raised_cents)} · {/if}
			{#if org.txn_total !== null}{count(org.txn_total)} transactions · {/if}
			<a href={hcbOrgUrl(org.slug)} rel="noopener" target="_blank">View on HCB</a>
			{#if org.website} · <a href={org.website} rel="noopener nofollow" target="_blank">Website</a>{/if}
		</p>
		{#if org.frozen}<p class="flag">This organization's funds are frozen.</p>{/if}
		{#if !org.listed && !org.stale}<p class="flag">Public on HCB but not listed in its directory.</p>{/if}
		{#if org.stale}<p class="flag">No longer listed publicly on HCB. Data below is from earlier crawls.</p>{/if}
		{#if !org.txn_crawled_at}<p class="flag">Transactions for this organization haven't been crawled yet.</p>{/if}
	</div>
</div>

{#if data.members.length}
	<details class="members">
		<summary>{data.members.length} {data.members.length === 1 ? 'member' : 'members'}</summary>
		<p>
			{#each data.members as m, i}<a href="/user/{m.id}">{m.full_name ?? m.id}</a>{i < data.members.length - 1 ? ', ' : ''}{/each}
		</p>
	</details>
{/if}

{#if data.cards.length}
	<details class="members">
		<summary>{data.cards.length} {data.cards.length === 1 ? 'card' : 'cards'}</summary>
		<RecordTable rows={data.cards} />
	</details>
{/if}
{#if data.offLedger.length}
	<details class="members">
		<summary>{data.offLedger.length} {data.offLedger.length === 1 ? 'record' : 'records'} not on the ledger</summary>
		<p>Transfers, invoices and other HCB records with no matching transaction, such as canceled or unpaid ones.</p>
		<RecordTable rows={data.offLedger} />
	</details>
{/if}
{#if data.activity.length}
	<details class="members">
		<summary>Recent activity</summary>
		<ActivityList rows={data.activity} show={['user', 'txn']} />
	</details>
{/if}

<SearchView result={data.result} base="/org/{org.slug}" placeholder="Search {org.name}" hide={['org']} />

<style>
	.head {
		display: flex;
		gap: 1rem;
		align-items: center;
		margin-bottom: 0.75rem;
	}
	img {
		border-radius: 8px;
		object-fit: cover;
	}
	h1 {
		margin: 0;
		font-size: 1.5rem;
	}
	.facts {
		margin: 0.15rem 0 0;
		color: var(--muted);
	}
	.flag {
		margin: 0.3rem 0 0;
		color: #9a6700;
	}
	.members {
		margin-bottom: 1rem;
		color: var(--muted);
	}
	.members summary {
		cursor: pointer;
		width: fit-content;
	}
	.members p {
		margin: 0.4rem 0 0;
	}
</style>

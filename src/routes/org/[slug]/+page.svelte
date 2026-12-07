<script lang="ts">
	import Network from '@lucide/svelte/icons/network';
	import Users from '@lucide/svelte/icons/users';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Gift from '@lucide/svelte/icons/gift';
	import FileText from '@lucide/svelte/icons/file-text';
	import Activity from '@lucide/svelte/icons/activity';
	import Building from '@lucide/svelte/icons/building';
	import Tag from '@lucide/svelte/icons/tag';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Wallet from '@lucide/svelte/icons/wallet';
	import HandCoins from '@lucide/svelte/icons/hand-coins';
	import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Globe from '@lucide/svelte/icons/globe';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import Snowflake from '@lucide/svelte/icons/snowflake';
	import CornerLeftUp from '@lucide/svelte/icons/corner-left-up';
	import SearchView from '#lib/components/SearchView.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import GrantTable from '#lib/components/GrantTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import { categoryLabel, count, hcbOrgUrl, money } from '#lib/format.ts';
	let { data } = $props();
	const org = $derived(data.org);
</script>

<svelte:head><title>{org.name} · HCB Search</title></svelte:head>

<div class="head">
	{#if org.logo}<img src={org.logo} alt="" width="56" height="56" />{/if}
	<div>
		{#if data.parent}<p class="parent"><CornerLeftUp />Part of <a href="/org/{data.parent.slug}">{data.parent.name}</a></p>{/if}
		<h1>{org.name}</h1>
		{#if org.description}<p class="description">{org.description}</p>{/if}
		<p class="facts">
			{#if org.category}<Tag />{categoryLabel(org.category)} · {/if}
			{#if org.country}<MapPin />{org.country} · {/if}
			{#if org.balance_cents !== null}<Wallet />Balance {money(org.balance_cents)} · {/if}
			{#if org.total_raised_cents !== null}<HandCoins />Raised {money(org.total_raised_cents)} · {/if}
			{#if org.txn_total !== null}<ArrowLeftRight />{count(org.txn_total)} transactions · {/if}
			<a href={hcbOrgUrl(org.slug)} rel="noopener" target="_blank">View on HCB<ExternalLink class="after" size={13} /></a>
			{#if org.website} · <a href={org.website} rel="noopener nofollow" target="_blank"><Globe />Website</a>{/if}
		</p>
		{#if org.frozen}<p class="flag"><Snowflake />This organization's funds are frozen.</p>{/if}
		{#if !org.listed && !org.stale}<p class="flag"><TriangleAlert />Public on HCB but not listed in its directory.</p>{/if}
		{#if org.stale}<p class="flag"><TriangleAlert />No longer listed publicly on HCB. Data below is from earlier crawls.</p>{/if}
		{#if !org.txn_crawled_at}<p class="flag"><TriangleAlert />Transactions for this organization haven't been crawled yet.</p>{/if}
	</div>
</div>

{#if data.children.length}
	<details class="members">
		<summary><Network />{count(data.children.length)} sub-organizations</summary>
		<p>
			{#each data.children as c, i (c.slug)}<a href="/org/{c.slug}">{c.name}</a>{i < data.children.length - 1 ? ', ' : ''}{/each}
		</p>
	</details>
{/if}

{#if data.members.length}
	<details class="members">
		<summary><Users />{data.members.length} {data.members.length === 1 ? 'member' : 'members'}</summary>
		<p>
			{#each data.members as m, i}<a href="/user/{m.id}">{m.full_name ?? m.id}</a>{i < data.members.length - 1 ? ', ' : ''}{/each}
		</p>
	</details>
{/if}

{#if data.cards.length}
	<details class="members">
		<summary><CreditCard />{data.cards.length} {data.cards.length === 1 ? 'card' : 'cards'}</summary>
		<RecordTable rows={data.cards} />
	</details>
{/if}
{#if data.grants.length}
	<details class="members">
		<summary><Gift />{count(data.grantTotal)} card {data.grantTotal === 1 ? 'grant' : 'grants'}</summary>
		{#if data.grantTotal > data.grants.length}<p>The {count(data.grants.length)} newest.</p>{/if}
		<GrantTable rows={data.grants} />
	</details>
{/if}
{#if data.offLedger.length}
	<details class="members">
		<summary><FileText />{data.offLedger.length} {data.offLedger.length === 1 ? 'record' : 'records'} not on the ledger</summary>
		<p>Transfers, invoices and other HCB records with no matching transaction, such as canceled or unpaid ones.</p>
		<RecordTable rows={data.offLedger} />
	</details>
{/if}
{#if data.activity.length}
	<details class="members">
		<summary><Activity />Recent activity</summary>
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
	.parent {
		margin: 0 0 0.1rem;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.description {
		margin: 0.2rem 0 0;
		max-width: 70ch;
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

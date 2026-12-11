<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import MerchantIcon from '#lib/components/MerchantIcon.svelte';
	import { count, date, merchantHref, money } from '#lib/format.ts';
	let { data } = $props();
	const listHref = (exact: boolean) => {
		const parts = [exact && 'exact', data.q && `q=${encodeURIComponent(data.q)}`].filter(Boolean);
		return parts.length ? `/merchants?${parts.join('&')}` : '/merchants';
	};
</script>

<Meta title="Merchants" description="Where organizations on HCB spend with their cards." image="/og/page/merchants" />

<PageHeader title="Merchants">
	{#snippet facts()}
		{#if data.exact}
			Where organizations spend with their cards, starting with the merchants that the most organizations use. Each exact name is
			its own row. <a href={listHref(false)}>Group spellings</a>
		{:else}
			Where organizations spend with their cards, starting with the merchants that the most organizations use. Spellings of the same
			name count as one merchant. <a href={listHref(true)}>Exact names</a>
		{/if}
	{/snippet}
</PageHeader>

<form method="GET" action="/merchants" class="searchbar">
	<input type="search" name="q" value={data.q} placeholder="Find a merchant" aria-label="Find a merchant" autocomplete="off" spellcheck="false" />
	{#if data.exact}<input type="hidden" name="exact" value="" />{/if}
	<button type="submit" class="button">Search</button>
</form>

{#if data.rows.length}
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th>Merchant</th>
					<th class="num">Organizations</th>
					<th class="num">Transactions</th>
					<th class="num">Spent</th>
					<th class="date">Last one</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rows as m (m.name)}
					<tr>
						<td><a class="name" href={merchantHref(m.name, data.exact)}><MerchantIcon name={m.name} hold />{m.name}</a></td>
						<td class="num">{count(m.orgs)}</td>
						<td class="num muted">{count(m.swipes)}</td>
						<td class="num">{money(m.spent)}</td>
						<td class="date muted">{date(m.last)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.rows.length === 100}<p class="muted more">The first 100. Search to find others.</p>{/if}
{:else}
	<p class="empty">No merchants match.</p>
{/if}

<style>
	.searchbar {
		margin-bottom: 1.25rem;
	}
	.name {
		font-weight: 600;
	}
	.more {
		font-size: var(--fs-sm);
	}
</style>

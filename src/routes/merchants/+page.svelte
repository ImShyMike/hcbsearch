<script lang="ts">
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { count, date, merchantHref, money } from '#lib/format.ts';
	let { data } = $props();
</script>

<svelte:head><title>Merchants · HCB Search</title></svelte:head>

<PageHeader title="Merchants">
	{#snippet facts()}Where card swipes go, by the name on the swipe. Most organizations first.{/snippet}
</PageHeader>

<form method="GET" action="/merchants" class="searchbar">
	<input type="search" name="q" value={data.q} placeholder="Find a merchant" aria-label="Find a merchant" autocomplete="off" spellcheck="false" />
	<button type="submit" class="button">Search</button>
</form>

{#if data.rows.length}
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th>Merchant</th>
					<th class="num">Organizations</th>
					<th class="num">Swipes</th>
					<th class="num">Spent</th>
					<th class="date">Last swipe</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rows as m (m.name)}
					<tr>
						<td><a class="name" href={merchantHref(m.name)}>{m.name}</a></td>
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

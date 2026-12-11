<script lang="ts">
	// An org that isn't public on HCB, from its transfers with public orgs.
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import MonthChart from '#lib/components/MonthChart.svelte';
	import SearchView from '#lib/components/SearchView.svelte';
	import { count, date, money } from '#lib/format.ts';
	import { periodFilter } from '#lib/months.ts';
	let { data } = $props();
	const o = $derived(data.org);
	const base = $derived(`/private/${o.slug}`);
	const withQ = (q: string) => `${base}?q=${encodeURIComponent(q)}#transactions`;
	const figures = $derived([
		{ label: 'Received', value: money(o.received), income: true },
		{ label: 'Sent', value: money(o.sent) },
		{ label: 'Transfers', value: count(o.transfers) }
	]);
</script>

<Meta title={o.name} description="Transfers between {o.name} and public organizations on HCB." image="/og/private/{o.slug}" index={false} />

<PageHeader title={o.name} {figures}>
	{#snippet facts()}
		Transfers with public organizations{o.first_date ? ` since ${date(o.first_date)}` : ''}
	{/snippet}
</PageHeader>

<p class="notice">This organization has transparency mode off on HCB, so its own transactions aren't public. Only its transfers with public organizations are shown here.</p>

{#if data.months.length}
	<h2>Per {data.unit}</h2>
	<MonthChart months={data.months} unit={data.unit} inLabel="Received" outLabel="Sent" href={(m) => withQ(periodFilter(m, data.unit))} />
{/if}

<h2>Organizations</h2>
<div class="scroll partners">
	<table>
		<thead><tr><th>Organization</th><th class="num">Transfers</th><th class="num">Received</th><th class="num">Sent</th></tr></thead>
		<tbody>
			{#each data.partners as p (p.slug)}
				<tr>
					<td><a href="/org/{p.slug}">{p.name}</a></td>
					<td class="num muted">{count(p.transfers)}</td>
					<td class="num">{p.received ? money(p.received) : ''}</td>
					<td class="num">{p.sent ? money(p.sent) : ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<h2 id="transactions">Transfers</h2>
<p class="muted note">Each row is the public organization's side, so the signs are reversed.</p>
<SearchView result={data.result} {base} flip placeholder="Search {o.name} transfers" />

<style>
	.partners {
		max-width: 40rem;
	}
	.note {
		margin: -0.4rem 0 0.8rem;
		font-size: var(--fs-sm);
	}
</style>

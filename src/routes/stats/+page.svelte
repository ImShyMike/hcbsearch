<script lang="ts">
	import { typeIcon } from '#lib/icons.ts';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import HandHeart from '@lucide/svelte/icons/hand-heart';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Trophy from '@lucide/svelte/icons/trophy';
	import Tags from '@lucide/svelte/icons/tags';
	import Gift from '@lucide/svelte/icons/gift';
	import Globe from '@lucide/svelte/icons/globe';
	import { categoryLabel, count, date, money } from '#lib/format.ts';
	import Ago from '#lib/components/Ago.svelte';
	let { data } = $props();

	const LABELS: Record<string, string> = {
		donation: 'Donations',
		invoice: 'Invoices',
		card_charge: 'Card charges',
		reimbursed_expense: 'Reimbursements',
		ach_transfer: 'ACH transfers',
		card_grant: 'Card grants',
		check: 'Checks',
		wire_transfer: 'Wires',
		wise_transfer: 'Wise transfers',
		paypal_transfer: 'PayPal transfers',
		hcb_fee: 'HCB fees'
	};

	// Whole dollars: cents are noise at this size.
	const dollars = (cents: number) => money(Math.round(cents / 100) * 100).replace(/\.00$/, '');
	const yearMax = $derived(Math.max(1, ...data.years.flatMap((y) => [y.inflow, y.outflow])));
	const given = $derived(data.grants.reduce((n, g) => n + g.given, 0));
	const grantCount = $derived(data.grants.reduce((n, g) => n + g.n, 0));
</script>

<svelte:head><title>Stats · HCB Search</title></svelte:head>

<div class="title">
	<h1><ChartColumn size={22} />Stats</h1>
	<p class="muted">Updated <Ago at={data.at} serverNow={data.at} /></p>
</div>

<p class="lead">
	<strong>{dollars(data.totals.balance)}</strong> held by {count(data.totals.orgs)} public organizations.
	{count(data.totals.txns)} transactions{#if data.totals.first}{` since ${date(data.totals.first)}`}{/if}.
</p>

<div class="cols">
	<section>
		<h2><HandHeart />Donations and invoices</h2>
		<table>
			<tbody>
				{#each data.incoming as t}
					{@const I = typeIcon(t.type)}
					<tr><td><I />{LABELS[t.type] ?? t.type}</td><td class="num">{dollars(t.total)}</td><td class="num muted">{count(t.n)}</td></tr>
				{/each}
			</tbody>
		</table>
	</section>
	<section>
		<h2><ShoppingBag />Spending</h2>
		<table>
			<tbody>
				{#each data.outgoing as t}
					{@const I = typeIcon(t.type)}
					<tr><td><I />{LABELS[t.type] ?? t.type}</td><td class="num">{dollars(t.total)}</td><td class="num muted">{count(t.n)}</td></tr>
				{/each}
			</tbody>
		</table>
	</section>
</div>
<p class="muted small">
	Bank deposits and transfers between organizations aren't counted, since many of them just move money between accounts. Most
	money arrives that way, so these don't add up to the balance.
</p>

<h2><CalendarDays />By year</h2>
<table class="years">
	<thead><tr><th></th><th class="num"><span class="key in"></span>Donations and invoices</th><th class="num"><span class="key out"></span>Spending</th><th class="num">Transactions</th><th></th></tr></thead>
	<tbody>
		{#each data.years as y}
			<tr>
				<td>{y.year}</td>
				<td class="num">{dollars(y.inflow)}</td>
				<td class="num">{dollars(y.outflow)}</td>
				<td class="num muted">{count(y.n)}</td>
				<td class="bars" aria-hidden="true">
					<div class="bar in" style="width: {(y.inflow / yearMax) * 100}%"></div>
					<div class="bar out" style="width: {(y.outflow / yearMax) * 100}%"></div>
				</td>
			</tr>
		{/each}
	</tbody>
</table>

<div class="cols">
	<section>
		<h2><Trophy />Biggest balances</h2>
		<table>
			<tbody>
				{#each data.top as o}
					<tr><td><a href="/org/{o.slug}">{o.name}</a></td><td class="num">{dollars(o.balance)}</td></tr>
				{/each}
			</tbody>
		</table>
	</section>
	<section>
		<h2><Tags />By category</h2>
		<table>
			<tbody>
				{#each data.categories as c}
					<tr>
						<td>{c.category ? categoryLabel(c.category) : 'None'}</td>
						<td class="num muted">{count(c.n)} orgs</td>
						<td class="num">{dollars(c.balance)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
</div>

<div class="cols">
	<section>
		<h2><Gift />Card grants</h2>
		<p>{count(grantCount)} grants, {dollars(given)} given.</p>
		<table>
			<tbody>
				{#each data.grants as g}
					<tr>
						<td>{g.status ?? 'Unknown'}</td>
						<td class="num muted">{count(g.n)}</td>
						<td class="num">{dollars(g.given)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
	{#if data.countries.length}
		<section>
			<h2><Globe />Countries</h2>
			<p class="muted">From HCB's directory, which not every organization is listed in.</p>
			<table>
				<tbody>
					{#each data.countries as c}
						<tr><td>{c.country}</td><td class="num">{count(c.n)} orgs</td></tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
</div>

<style>
	h1 {
		margin: 0 0 0.5rem;
		font-size: 1.5rem;
	}
	h2 {
		font-size: 1rem;
		margin: 1.5rem 0 0.4rem;
	}
	.title {
		display: flex;
		align-items: baseline;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.title p {
		margin: 0;
		font-size: 0.875rem;
	}
	.lead {
		font-size: 1.125rem;
	}
	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: 0 3rem;
	}
	section p {
		margin: 0 0 0.4rem;
	}
	table {
		border-collapse: collapse;
	}
	th {
		text-align: left;
		font-weight: 500;
		color: var(--muted);
		padding: 0 1.25rem 0.25rem 0;
	}
	td {
		padding: 0.25rem 1.25rem 0.25rem 0;
		border-bottom: 1px solid var(--border);
		vertical-align: top;
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: 0.875rem;
	}
	.bars {
		width: 16rem;
		vertical-align: middle;
	}
	.bar {
		height: 5px;
		margin: 2px 0;
		border-radius: 2px;
	}
	.key {
		display: inline-block;
		width: 0.6rem;
		height: 0.6rem;
		margin-right: 0.35rem;
		border-radius: 2px;
	}
	.in {
		background: var(--accent-ink);
	}
	.out {
		background: var(--accent);
	}
</style>

<script lang="ts">
	import { typeIcon } from '#lib/icons.ts';
	import { categoryLabel, count, date, money } from '#lib/format.ts';
	import Ago from '#lib/components/Ago.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	let { data } = $props();

	const LABELS: Record<string, string> = {
		donation: 'Donations',
		invoice: 'Invoices',
		card_charge: 'Card swipes',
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
	const sum = (key: 'n' | 'given' | 'back' | 'balance', status?: string) =>
		data.grants.filter((g) => !status || g.status === status).reduce((n, g) => n + g[key], 0);
	const given = $derived(sum('given'));
	const grantCount = $derived(sum('n'));
	const grantParts = $derived.by(() => {
		const active = sum('balance', 'Active');
		const invited = sum('balance', 'Invited');
		const back = sum('back');
		const left = sum('balance');
		return [
			{ label: 'Spent', cents: given - back - left },
			{ label: 'Came back to the organization', cents: back },
			{ label: 'Still on active grants', cents: active },
			{ label: 'On invites nobody has accepted yet', cents: invited },
			{ label: 'On frozen cards', cents: left - active - invited }
		];
	});
	const figures = $derived([
		{ label: 'Held by public organizations', value: dollars(data.totals.balance) },
		{ label: 'Organizations', value: count(data.totals.orgs) },
		{ label: data.totals.first ? `Transactions since ${date(data.totals.first)}` : 'Transactions', value: count(data.totals.txns) }
	]);
</script>

<svelte:head><title>Stats · HCB Search</title></svelte:head>

<PageHeader title="Stats" {figures}>
	{#snippet facts()}Updated <Ago at={data.at} serverNow={data.at} />{/snippet}
</PageHeader>

<div class="cols">
	<section>
		<h2>Donations and invoices</h2>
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
		<h2>Spending</h2>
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

<h2>By year</h2>
<div class="scroll">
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
</div>

<div class="cols">
	<section>
		<h2>Biggest balances</h2>
		<table>
			<tbody>
				{#each data.top as o}
					<tr><td><a href="/org/{o.slug}">{o.name}</a></td><td class="num">{dollars(o.balance)}</td></tr>
				{/each}
			</tbody>
		</table>
	</section>
	<section>
		<h2>By category</h2>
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
		<h2>Card grants</h2>
		<p>{count(grantCount)} grants, {dollars(given)} given.</p>
		<table>
			<tbody>
				{#each grantParts as part (part.label)}
					<tr><td>{part.label}</td><td class="num">{dollars(part.cents)}</td></tr>
				{/each}
			</tbody>
		</table>
		<p class="muted small note">Money comes back when a grant is canceled or expires, or when the organization takes some back early.</p>
		<table>
			<thead>
				<tr><th>Status</th><th class="num">Grants</th><th class="num">Given</th></tr>
			</thead>
			<tbody>
				{#each data.grants as g}
					<tr>
						<td>{g.status === 'Returned' ? 'Returned (canceled)' : (g.status ?? 'Unknown')}</td>
						<td class="num muted">{count(g.n)}</td>
						<td class="num">{dollars(g.given)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
	{#if data.countries.length}
		<section>
			<h2>Countries</h2>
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
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 0 3rem;
	}
	section p {
		margin: 0 0 0.4rem;
	}
	.small {
		font-size: var(--fs-sm);
	}
	.note {
		margin: 0.5rem 0 1.25rem;
	}
	.years td:first-child {
		font-weight: 600;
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
		background: var(--chart-out);
	}
	@media (max-width: 720px) {
		.bars,
		.years th:last-child {
			display: none;
		}
	}
</style>

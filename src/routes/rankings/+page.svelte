<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { categoryLabel, count, money } from '#lib/format.ts';
	import type { RankBy } from '#lib/server/rankings.ts';
	let { data } = $props();

	const BY: Record<RankBy, { label: string; column: string; note: string }> = {
		donations_and_invoices: { label: 'Donations and invoices', column: 'Raised', note: 'Money from donations and paid invoices.' },
		spent: { label: 'Spending', column: 'Spent', note: 'Card transactions, reimbursements, payments, card grants and HCB fees.' },
		transactions: { label: 'Transactions', column: 'Transactions', note: 'Every transaction on the ledger.' },
		balance: { label: 'Balance', column: 'Balance', note: 'Balance today.' },
		total_raised: { label: 'Total raised', column: 'Raised', note: "HCB's own all-time figure, which also counts bank deposits and transfers in." }
	};
	const info = $derived(BY[data.by]);
	const value = (v: number) => (data.by === 'transactions' ? count(v) : money(Math.round(v / 100) * 100).replace(/\.00$/, ''));
	const scope = $derived(
		[data.year && `in ${data.year}`, data.category && categoryLabel(data.category).toLowerCase(), data.country && `in ${data.country}`]
			.filter(Boolean)
			.join(', ')
	);
</script>

<Meta title="Rankings" description="Organizations on HCB ranked by money raised, spending, transactions or balance." />

<PageHeader title="Rankings">
	{#snippet facts()}
		Organizations only. {info.note} Transfers between organizations count as neither.
	{/snippet}
</PageHeader>

<form method="GET" action="/rankings" class="controls">
	<label>
		<span>Rank by</span>
		<select name="by" value={data.by} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
			{#each Object.entries(BY) as [key, b] (key)}<option value={key}>{b.label}</option>{/each}
		</select>
	</label>
	<label>
		<span>Year</span>
		<select name="year" value={data.year ?? ''} disabled={!data.dated} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
			<option value="">All time</option>
			{#each data.years as y (y)}<option value={y}>{y}</option>{/each}
		</select>
	</label>
	<label>
		<span>Category</span>
		<select name="category" value={data.category ?? ''} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
			<option value="">Any</option>
			{#each data.categories as c (c)}<option value={c}>{categoryLabel(c)}</option>{/each}
		</select>
	</label>
	<label>
		<span>Country</span>
		<select name="country" value={data.country ?? ''} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
			<option value="">Any</option>
			{#each data.countries as c (c)}<option value={c}>{c}</option>{/each}
		</select>
	</label>
	<button type="submit" class="button">Show</button>
</form>

{#if data.rows.length}
	<div class="scroll">
		<table>
			<caption class="visually-hidden">Top organizations by {info.label.toLowerCase()}{scope ? `, ${scope}` : ''}</caption>
			<thead>
				<tr>
					<th class="num rank">#</th>
					<th>Organization</th>
					<th class="wide">Category</th>
					<th class="wide">Country</th>
					<th class="num">{info.column}</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rows as o, i (o.slug)}
					<tr>
						<td class="num muted rank">{i + 1}</td>
						<td>
							<a class="name" href="/org/{o.slug}">{o.name}</a>
							{#if o.category || o.country}<div class="meta phone">{[o.category && categoryLabel(o.category), o.country].filter(Boolean).join(', ')}</div>{/if}
						</td>
						<td class="muted wide">{o.category ? categoryLabel(o.category) : ''}</td>
						<td class="muted wide">{o.country ?? ''}</td>
						<td class="num">{value(o.value)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.rows.length === 50}<p class="muted more">The top 50.</p>{/if}
{:else}
	<p class="empty">No organizations match.</p>
{/if}

<style>
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.75rem 1rem;
		margin-bottom: 1.25rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		font-size: var(--fs-sm);
		color: var(--muted);
	}
	select {
		min-height: 2.25rem;
		padding: 0 0.5rem;
		border: 1px solid var(--border);
		border-radius: 6px;
		font: inherit;
		font-size: 0.95rem;
		max-width: 16rem;
	}
	select:disabled {
		opacity: 0.6;
	}
	.rank {
		width: 3rem;
	}
	.name {
		font-weight: 600;
	}
	.more {
		font-size: var(--fs-sm);
	}
	.phone {
		display: none;
	}
	@media (max-width: 600px) {
		.wide {
			display: none;
		}
		.phone {
			display: block;
		}
		.controls label {
			flex: 1 1 40%;
		}
		select {
			max-width: none;
			width: 100%;
		}
	}
</style>

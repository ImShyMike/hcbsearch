<script lang="ts">
	// A card's or card grant's page: its header, spending over time, where it went, then its transactions.
	import Meta from './Meta.svelte';
	import MonthChart from './MonthChart.svelte';
	import SearchView from './SearchView.svelte';
	import SubjectHeader, { subjectTitle } from './SubjectHeader.svelte';
	import { count, merchantHref, money, signedMoney, toneClass } from '#lib/format.ts';
	import { filterToken } from '#lib/search/query.ts';
	import { periodFilter, type Month, type Unit } from '#lib/months.ts';
	import type { Subject } from '#lib/server/subject.ts';
	import type { GrantItem, SpendMerchant } from '#lib/server/spending.ts';
	import LocalTime from './LocalTime.svelte';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import Receipt from '@lucide/svelte/icons/receipt';
	import type { SearchResult } from '#lib/server/search.ts';

	let {
		subject,
		unit,
		months,
		merchants,
		result,
		items
	}: { subject: Subject; unit: Unit; months: Month[]; merchants: SpendMerchant[]; result?: SearchResult; items?: GrantItem[] } = $props();

	const base = $derived(`/${subject.kind}/${subject.id}`);
	const withQ = (q: string) => `${base}?q=${encodeURIComponent(q)}#transactions`;
	const spentAny = $derived(months.some((m) => m.outflow > 0));
	const noun = $derived(subject.kind === 'grant' ? 'card grant' : 'card');

	// What a spending row was, with HCB's status for rows that haven't settled.
	function itemKind(it: GrantItem) {
		if (it.kind === 'Card grant') return it.amount_cents > 0 ? 'grant money added' : 'grant money taken back';
		if (it.kind === 'Card charge') return it.status ? `${it.status} card transaction` : 'card transaction';
		return [it.kind?.toLowerCase(), it.status].filter(Boolean).join(', ');
	}
</script>

<Meta title={subjectTitle(subject)} description="Spending on one {noun} from {subject.org_name ?? 'an organization'} on HCB." image="/og/{subject.kind}/{subject.id}" index={false} />

<SubjectHeader {subject} />

{#if spentAny}
	<h2>Spent per {unit}</h2>
	<MonthChart {months} {unit} outLabel="Spent" href={result ? (m) => withQ(periodFilter(m, unit)) : undefined} />
{/if}

{#if merchants.length}
	<h2>Where it went</h2>
	<div class="scroll merchants">
		<table>
			<thead><tr><th>Merchant</th><th class="num">Transactions</th><th class="num">Spent</th></tr></thead>
			<tbody>
				{#each merchants as m (m.name)}
					<tr>
						<td>{#if m.merchant}<a href={merchantHref(m.name)}>{m.name}</a>{:else}{m.name}{/if}</td>
						<td class="num">{#if result}<a href={withQ(filterToken('merchant', m.name))} title="This {noun}'s transactions at {m.name}">{count(m.swipes)}</a>{:else}{count(m.swipes)}{/if}</td>
						<td class="num">{money(m.spent)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

{#if result}
	<h2 id="transactions">Transactions</h2>
	<SearchView {result} {base} placeholder="Search this {noun}'s transactions" />
{:else if items}
	<h2 id="transactions">Spending</h2>
	{#if items.length}
		<div class="scroll">
			<table>
				<thead><tr><th class="date">Date</th><th>Memo</th><th class="num">Amount</th></tr></thead>
				<tbody>
					{#each items as it, i (i)}
						<tr class={toneClass(it.status, 'charge') || (it.amount_cents > 0 ? 'tone-in' : '')}>
							<td class="date"><LocalTime at={it.at} withDate /></td>
							<td>
								{#if it.txn_id}<a href="/txn/{it.txn_id}">{it.memo || it.kind}</a>{:else}{it.memo || it.kind}{/if}
								<div class="meta">
									{[itemKind(it), it.receipt_count ? `${it.receipt_count} ${it.receipt_count === 1 ? 'receipt' : 'receipts'}` : it.receipts_missing ? 'missing receipt' : null, it.comment_count ? `${it.comment_count} ${it.comment_count === 1 ? 'comment' : 'comments'}` : null].filter(Boolean).join(', ')}
								</div>
							</td>
							<td class="num">
								{#if it.receipt_count}<span class="receipt" title="Has a receipt"><ReceiptText size={14} /></span>{:else if it.receipts_missing}<span class="receipt missing" title="Missing receipt"><Receipt size={14} /></span>{/if}
								{signedMoney(it.amount_cents)}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="muted more">From the grant's spending page on HCB.</p>
	{:else}
		<p class="empty">No spending yet.</p>
	{/if}
{/if}

<style>
	.merchants {
		max-width: 36rem;
	}
	.receipt {
		margin-right: 0.3rem;
		color: var(--muted);
	}
	.receipt.missing :global(.icon) {
		color: var(--red);
	}
	.more {
		margin: 0.6rem 0 0;
		font-size: var(--fs-sm);
	}
</style>

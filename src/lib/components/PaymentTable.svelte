<script lang="ts">
	import { typeIcon } from '#lib/icons.ts';
	import type { PaymentRow } from '#lib/server/records.ts';
	import { date, money, payeeHref, statusInk, toneClass } from '#lib/format.ts';

	let { rows }: { rows: PaymentRow[] } = $props();

	// Payment kinds as transaction types, for the label and icon.
	const TYPES: Record<string, { type: string; label: string }> = {
		ach: { type: 'ach_transfer', label: 'ACH transfer' },
		check: { type: 'check', label: 'Check' },
		wire: { type: 'wire_transfer', label: 'Wire' },
		wise: { type: 'wise_transfer', label: 'Wise transfer' },
		paypal: { type: 'paypal_transfer', label: 'PayPal transfer' },
		payment: { type: 'payment', label: 'Payment' }
	};
	const kindOf = (kind: string) => TYPES[kind] ?? { type: kind, label: kind };
	const day = (d: Date) => date(new Date(d).toISOString().slice(0, 10));
</script>

<div class="scroll">
	<table>
		<thead>
			<tr>
				<th>Date</th>
				<th>Payment</th>
				<th>Status</th>
				<th class="num">Amount</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as p (`${p.kind}:${new Date(p.created_at).getTime()}:${p.n}`)}
				{@const k = kindOf(p.kind)}
				{@const I = typeIcon(k.type)}
				<tr class={toneClass(p.status, p.kind)}>
					<td class="date">{day(p.created_at)}</td>
					<td>
						<span class="what"><I />{#if p.name && p.txn_id}<a href={payeeHref(p.name)}>{p.name}</a>{:else}{p.name ?? k.label}{/if}</span>
						<div class="meta">
							{k.label}{#if p.purpose && p.purpose !== p.name}, for {p.purpose}{/if}{#if p.txn_id}, <a href="/txn/{p.txn_id}">transaction</a>{/if}
						</div>
					</td>
					<td class={statusInk(p.status, p.kind)}>{p.status ?? ''}</td>
					<td class="num">{money(Math.abs(p.amount_cents))}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.what {
		font-weight: 600;
	}
</style>

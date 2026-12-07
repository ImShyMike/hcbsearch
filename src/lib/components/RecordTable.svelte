<script lang="ts">
	import { typeIcon } from '#lib/icons.ts';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Building from '@lucide/svelte/icons/building';
	import FileText from '@lucide/svelte/icons/file-text';
	import type { RecordRow } from '#lib/server/records.ts';
	import { date, money, typeLabel } from '#lib/format.ts';

	let { rows, showOrg = false }: { rows: RecordRow[]; showOrg?: boolean } = $props();

	const day = (d: Date | null) => (d ? date(new Date(d).toISOString().slice(0, 10)) : '');
	const label = (r: RecordRow) =>
		r.kind === 'card' ? `${r.card_type ?? ''} card`.trim() : typeLabel(r.kind);
</script>

<table>
	<thead>
		<tr>
			<th><Calendar size={14} />Date</th>
			{#if showOrg}<th><Building size={14} />Organization</th>{/if}
			<th><FileText size={14} />Record</th>
			<th>Status</th>
			<th class="num">Amount</th>
		</tr>
	</thead>
	<tbody>
		{#each rows as r (r.id + r.org_slug)}
			{@const I = typeIcon(r.kind)}
			<tr>
				<td class="date">{day(r.happened_at)}</td>
				{#if showOrg}<td><a href="/org/{r.org_slug}">{r.org_name}</a></td>{/if}
				<td>
					<span class="what"><I />{r.name ?? label(r)}</span>
					<div class="meta">
						{#if r.name}{label(r)}{/if}{#if r.user_id}{r.name ? ', ' : ''}<a href="/user/{r.user_id}">{r.user_name ?? r.user_id}</a>{/if}{#if r.other_slug}, from <a href="/org/{r.other_slug}">{r.other_name}</a>{/if}{#if r.txn_id}, <a href="/txn/{r.txn_id}">transaction</a>{/if}
						<code>{r.id}</code>
					</div>
				</td>
				<td>{r.status?.replace(/_/g, ' ') ?? ''}</td>
				<td class="num">{r.amount_cents === null ? '' : money(Math.abs(r.amount_cents))}</td>
			</tr>
		{/each}
	</tbody>
</table>

<style>
	table {
		width: 100%;
		border-collapse: collapse;
		margin: 0.5rem 0 0;
	}
	th {
		text-align: left;
		font-size: 0.8rem;
		font-weight: 600;
		border-bottom: 1px solid var(--border-strong);
		padding: 0.35rem 0.5rem;
	}
	td {
		border-bottom: 1px solid var(--border);
		padding: 0.4rem 0.5rem;
		vertical-align: top;
	}
	td a {
		color: inherit;
	}
	.date {
		white-space: nowrap;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.what {
		font-weight: 500;
		text-transform: capitalize;
	}
	.meta {
		font-size: 0.8rem;
		color: var(--muted);
	}
	.meta code {
		margin-left: 0.25rem;
		font-size: 0.75rem;
	}
	.num {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
</style>

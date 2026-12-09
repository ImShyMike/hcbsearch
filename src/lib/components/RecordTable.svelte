<script lang="ts">
	import UserLink from './UserLink.svelte';
	import { typeIcon } from '#lib/icons.ts';
	import type { RecordRow } from '#lib/server/records.ts';
	import { date, money, statusInk, toneClass, typeLabel } from '#lib/format.ts';

	/** Records from HCB's payments page have no ID, and some have a purpose. */
	type Row = Omit<RecordRow, 'id'> & { id: string | null; key?: string; purpose?: string | null };

	let { rows, showOrg = false }: { rows: Row[]; showOrg?: boolean } = $props();

	const day = (d: Date | null) => (d ? date(new Date(d).toISOString().slice(0, 10)) : '');
	// HCB's Payments often have the same text as name and purpose.
	const purpose = (r: Row) => (r.purpose && r.purpose.toLowerCase() !== r.name?.toLowerCase() ? r.purpose : null);
	const label = (r: Row) =>
		r.kind === 'card' ? `${r.card_type ?? ''} card`.trim() : typeLabel(r.kind);
</script>

<div class="scroll">
<table>
	<thead>
		<tr>
			<th>Date</th>
			{#if showOrg}<th>Organization</th>{/if}
			<th>Record</th>
			<th>Status</th>
			<th class="num">Amount</th>
		</tr>
	</thead>
	<tbody>
		{#each rows as r (r.key ?? r.id + r.org_slug)}
			{@const I = typeIcon(r.kind)}
			<tr class={toneClass(r.status, r.kind)}>
				<td class="date">{day(r.happened_at)}</td>
				{#if showOrg}<td><a href="/org/{r.org_slug}">{r.org_name}</a></td>{/if}
				<td>
					{#if r.kind === 'card'}<a class="what" href="/card/{r.id}"><I />{r.name ?? label(r)}</a>{:else}<span class="what"><I />{r.name ?? label(r)}</span>{/if}
					<div class="meta">
						{#if r.name}{label(r)}{/if}{#if purpose(r)}{r.name ? ', ' : ''}{purpose(r)}{/if}{#if r.user_id}{r.name || purpose(r) ? ', ' : ''}<UserLink id={r.user_id} name={r.user_name} photo={r.user_photo} />{/if}{#if r.other_slug}, from <a href="/org/{r.other_slug}">{r.other_name}</a>{/if}{#if r.txn_id}, <a href="/txn/{r.txn_id}">transaction</a>{/if}
						{#if r.id}<code>{r.id}</code>{/if}
					</div>
				</td>
				<td class={statusInk(r.status, r.kind)}>{r.status?.replace(/_/g, ' ') ?? ''}</td>
				<td class="num">{r.amount_cents === null ? '' : money(Math.abs(r.amount_cents))}</td>
			</tr>
		{/each}
	</tbody>
</table>
</div>

<style>
	.what {
		font-weight: 600;
		text-transform: capitalize;
	}
	.meta code {
		margin-left: 0.25rem;
		font-size: var(--fs-xs);
	}
</style>

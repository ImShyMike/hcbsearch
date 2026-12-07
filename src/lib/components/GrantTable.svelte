<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Building from '@lucide/svelte/icons/building';
	import Gift from '@lucide/svelte/icons/gift';
	import type { GrantRow } from '#lib/server/records.ts';
	import { date, money } from '#lib/format.ts';

	let { rows, showOrg = false }: { rows: GrantRow[]; showOrg?: boolean } = $props();

	const day = (d: Date) => date(new Date(d).toISOString().slice(0, 10));
</script>

<table>
	<thead>
		<tr>
			<th><Calendar size={14} />Date</th>
			{#if showOrg}<th><Building size={14} />Organization</th>{/if}
			<th><Gift size={14} />Grant</th>
			<th>Status</th>
			<th class="num">Amount</th>
			<th class="num">Left</th>
		</tr>
	</thead>
	<tbody>
		{#each rows as g (g.id)}
			<tr>
				<td class="date">{day(g.created_at)}</td>
				{#if showOrg}<td><a href="/org/{g.org_slug}">{g.org_name}</a></td>{/if}
				<td>
					<a class="what" href="/?q={encodeURIComponent(`grant:${g.id}`)}">{g.purpose || 'Card grant'}</a>
					<div class="meta">
						{#if g.user_id}to <a href="/user/{g.user_id}">{g.user_name ?? g.recipient ?? g.user_id}</a>{:else if g.recipient}to {g.recipient}{/if}
						<a href="https://hcb.hackclub.com/grants/{g.id}/spending" rel="noopener" target="_blank">HCB<ExternalLink class="after" size={12} /></a>
					</div>
				</td>
				<td>{g.status ?? ''}</td>
				<td class="num">{money(g.amount_cents)}</td>
				<td class="num">{money(g.balance_cents)}</td>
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
	.date {
		white-space: nowrap;
		color: var(--muted);
	}
	.meta {
		font-size: 0.85rem;
		color: var(--muted);
	}
	.meta a {
		color: inherit;
		margin-right: 0.4rem;
	}
	.num {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
</style>

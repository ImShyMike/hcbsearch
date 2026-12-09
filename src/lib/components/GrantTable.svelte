<script lang="ts">
	import UserLink from './UserLink.svelte';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import type { GrantRow } from '#lib/server/records.ts';
	import { date, money, statusInk, toneClass } from '#lib/format.ts';

	let { rows, showOrg = false }: { rows: GrantRow[]; showOrg?: boolean } = $props();

	const day = (d: Date) => date(new Date(d).toISOString().slice(0, 10));
</script>

<div class="scroll">
<table>
	<thead>
		<tr>
			<th>Date</th>
			{#if showOrg}<th>Organization</th>{/if}
			<th>Grant</th>
			<th>Status</th>
			<th class="num">Amount</th>
			<th class="num">Left</th>
		</tr>
	</thead>
	<tbody>
		{#each rows as g (g.id)}
			<tr class={toneClass(g.status, 'grant')}>
				<td class="date">{day(g.created_at)}</td>
				{#if showOrg}<td><a href="/org/{g.org_slug}">{g.org_name}</a></td>{/if}
				<td>
					<a class="what" href="/grant/{g.id}">{g.purpose || 'Card grant'}</a>
					<div class="meta">
						{#if g.user_id || g.recipient}to <UserLink id={g.user_id} name={g.user_name ?? g.recipient} photo={g.user_photo} />{/if}
						<a href="https://hcb.hackclub.com/grants/{g.id}/spending" rel="noopener" target="_blank">HCB<ExternalLink class="after" size={12} /></a>
					</div>
				</td>
				<td class={statusInk(g.status, 'grant')}>{g.status ?? ''}</td>
				<td class="num">{money(g.amount_cents)}</td>
				<td class="num">{money(g.balance_cents)}</td>
			</tr>
		{/each}
	</tbody>
</table>
</div>

<style>
	.what {
		font-weight: 600;
	}
	.meta a {
		margin-right: 0.4rem;
	}
</style>

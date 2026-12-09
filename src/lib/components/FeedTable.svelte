<script lang="ts">
	import UserLink from './UserLink.svelte';
	import { activityIcon } from '#lib/icons.ts';
	import { activityLabel } from '#lib/activity.ts';
	import type { FeedRow } from '#lib/server/feed.ts';
	import { signedMoney, txnClass } from '#lib/format.ts';
	import LocalTime from './LocalTime.svelte';
	import Ago from './Ago.svelte';

	/** agoFrom: when the server made the rows; times then show how long ago instead of the clock time. */
	let { rows, agoFrom }: { rows: FeedRow[]; agoFrom?: Date | string } = $props();
</script>

<div class="scroll">
	<table class="feed">
		<thead>
			<tr><th>Time</th><th>Event</th><th>Organization</th><th>User</th><th class="num">Amount</th></tr>
		</thead>
		<tbody>
			{#each rows as a (a.id)}
				{@const I = activityIcon(a.key)}
				{@const href = a.txn_id ? `/txn/${a.txn_id}` : a.org_slug ? `/org/${a.org_slug}` : null}
				<tr class={txnClass(a)}>
					<td class="date">{#if agoFrom}<Ago at={a.created_at} serverNow={agoFrom} />{:else}<LocalTime at={a.created_at} withDate />{/if}</td>
					<td class="event">
						<I />{#if href}<a {href}>{activityLabel(a.key)}</a>{:else}{activityLabel(a.key)}{/if}
						{#if a.txn_id}<div class="meta">{a.txn_memo || '(no memo)'}</div>{/if}
					</td>
					<td class="org">{#if a.org_slug}<a href="/org/{a.org_slug}">{a.org_name}</a>{/if}</td>
					<td class="user">{#if a.user_id}<UserLink id={a.user_id} name={a.user_name} photo={a.user_photo} />{/if}</td>
					<td class="num amount" class:income={(a.amount_cents ?? 0) > 0}>{a.amount_cents !== null ? signedMoney(a.amount_cents) : ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.event {
		font-weight: 600;
	}
	.event .meta {
		font-weight: 400;
	}
	@media (max-width: 720px) {
		/* Not table rows anymore, so their padding and tint fill the whole row. */
		table,
		tbody {
			display: block;
		}
		thead {
			display: none;
		}
		tbody tr {
			display: flex;
			flex-wrap: wrap;
			column-gap: 0.75rem;
			/* Room to tap the organization without hitting a link on the line above. */
			row-gap: 0.35rem;
			padding: 0.55rem 0.5rem;
			border-bottom: 1px solid var(--border);
		}
		/* The cells drop their backgrounds here, so the row carries the tint. */
		tbody tr:global(.tone-in) {
			background: var(--row-in);
		}
		tbody tr:global(.tone-out) {
			background: var(--row-out);
		}
		tbody tr:global(.tone-wait) {
			background: var(--row-wait);
		}
		tbody tr::after {
			content: '';
			order: 3;
			flex-basis: 100%;
		}
		td {
			padding: 0;
			border: 0;
			background: none !important;
		}
		.event {
			order: 1;
			flex: 1 1 0;
			min-width: 0;
		}
		.amount {
			order: 2;
		}
		.date,
		.org,
		.user {
			order: 4;
			font-size: var(--fs-sm);
			color: var(--muted);
		}
		.org:empty,
		.user:empty,
		.amount:empty {
			display: none;
		}
	}
</style>

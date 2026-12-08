<script lang="ts">
	import UserLink from './UserLink.svelte';
	import { activityIcon } from '#lib/icons.ts';
	import type { ActivityRow } from '#lib/server/records.ts';
	import { activityLabel } from '#lib/activity.ts';
	import LocalTime from './LocalTime.svelte';

	let { rows, show = [] }: { rows: ActivityRow[]; show?: ('org' | 'user' | 'txn')[] } = $props();
</script>

<ol>
	{#each rows as a (a.id)}
		{@const I = activityIcon(a.key)}
		<li>
			<LocalTime at={a.created_at} withDate />
			<span class="key"><I />{activityLabel(a.key)}</span>
			{#if show.includes('org') && a.org_slug}in <a href="/org/{a.org_slug}">{a.org_name}</a>{/if}
			{#if show.includes('user') && a.user_id}by <UserLink id={a.user_id} name={a.user_name} photo={a.user_photo} />{/if}
			{#if show.includes('txn') && a.has_txn}· <a href="/txn/{a.txn_id}">{a.txn_memo || '(no memo)'}</a>{/if}
		</li>
	{/each}
</ol>

<style>
	ol {
		list-style: none;
		margin: 0.4rem 0 0;
		padding: 0;
	}
	li {
		padding: 0.4rem 0;
		border-bottom: 1px solid var(--border);
	}
	li :global(time) {
		display: inline-block;
		min-width: 9.5rem;
		color: var(--muted);
		font-size: var(--fs-sm);
		font-variant-numeric: tabular-nums;
		margin-right: 0.5rem;
	}
	.key {
		font-weight: 600;
	}
	/* Each entry is a sentence, so its links are underlined. */
	li :global(a) {
		text-decoration: underline;
	}
</style>

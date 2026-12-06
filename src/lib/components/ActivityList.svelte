<script lang="ts">
	import type { ActivityRow } from '#lib/server/records.ts';
	import LocalTime from './LocalTime.svelte';

	let { rows, show = [] }: { rows: ActivityRow[]; show?: ('org' | 'user' | 'txn')[] } = $props();

	// HCB's event keys, e.g. "raw_pending_stripe_transaction.create".
	const keyLabel = (k: string) => k.replace(/^raw_/, '').replace(/[._]/g, ' ');
</script>

<ol>
	{#each rows as a (a.id)}
		<li>
			<LocalTime at={a.created_at} withDate />
			<span class="key">{keyLabel(a.key)}</span>
			{#if show.includes('org') && a.org_slug}in <a href="/org/{a.org_slug}">{a.org_name}</a>{/if}
			{#if show.includes('user') && a.user_id}by <a href="/user/{a.user_id}">{a.user_name ?? a.user_id}</a>{/if}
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
		padding: 0.2rem 0;
	}
	li :global(time) {
		color: var(--muted);
		font-variant-numeric: tabular-nums;
		margin-right: 0.4rem;
	}
	.key {
		font-weight: 500;
	}
	a {
		color: inherit;
	}
</style>

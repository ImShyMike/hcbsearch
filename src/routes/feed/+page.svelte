<script lang="ts">
	import { GROUP_ICONS, activityIcon } from '#lib/icons.ts';
	import Activity from '@lucide/svelte/icons/activity';
	import List from '@lucide/svelte/icons/list';
	import Inbox from '@lucide/svelte/icons/inbox';
	import ArrowUpToLine from '@lucide/svelte/icons/arrow-up-to-line';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Clock from '@lucide/svelte/icons/clock';
	import Building from '@lucide/svelte/icons/building';
	import User from '@lucide/svelte/icons/user';
	import { ACTIVITY_GROUPS, activityLabel, type ActivityGroup } from '#lib/activity.ts';
	import { signedMoney } from '#lib/format.ts';
	import LocalTime from '#lib/components/LocalTime.svelte';
	let { data } = $props();

	const groups = Object.entries(ACTIVITY_GROUPS) as [ActivityGroup, (typeof ACTIVITY_GROUPS)[ActivityGroup]][];
	const href = (kind: string | null, before: string | null = null) => {
		const q = new URLSearchParams();
		if (kind) q.set('kind', kind);
		if (before) q.set('before', before);
		const s = q.toString();
		return s ? `/feed?${s}` : '/feed';
	};
</script>

<svelte:head><title>Feed · HCB Search</title></svelte:head>

<h1><Activity size={22} />Feed</h1>
<p class="muted">What's happening in public organizations, newest first. HCB's activity history starts in May 2024.</p>

<nav class="kinds">
	{#if data.kind}<a href={href(null)}><List />All</a>{:else}<strong><List class="ink" />All</strong>{/if}
	{#each groups as [key, g]}
		{@const I = GROUP_ICONS[key]}
		{#if data.kind === key}<strong><I class="ink" />{g.label}</strong>{:else}<a href={href(key)}><I />{g.label}</a>{/if}
	{/each}
</nav>

{#if data.rows.length}
	<table>
		<thead>
			<tr><th><Clock size={14} />Time</th><th><Activity size={14} />Event</th><th><Building size={14} />Organization</th><th><User size={14} />User</th><th class="num">Amount</th></tr>
		</thead>
		<tbody>
			{#each data.rows as a (a.id)}
				{@const I = activityIcon(a.key)}
				<tr>
					<td class="time"><LocalTime at={a.created_at} withDate /></td>
					<td>
						<I />{activityLabel(a.key)}
						{#if a.txn_id}<div class="meta"><a href="/txn/{a.txn_id}">{a.txn_memo || '(no memo)'}</a></div>{/if}
					</td>
					<td>{#if a.org_slug}<a href="/org/{a.org_slug}">{a.org_name}</a>{/if}</td>
					<td>{#if a.user_id}<a href="/user/{a.user_id}">{a.user_name ?? a.user_id}</a>{/if}</td>
					<td class="num" class:income={(a.amount_cents ?? 0) > 0}>{a.amount_cents !== null ? signedMoney(a.amount_cents) : ''}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<p class="muted"><Inbox />Nothing here.</p>
{/if}

<nav class="pager">
	{#if data.paged}<a href={href(data.kind)}><ArrowUpToLine />Newest</a>{/if}
	{#if data.next}<a href={href(data.kind, data.next)}>Older<ChevronRight class="after" /></a>{/if}
</nav>

<style>
	h1 {
		margin: 0 0 0.25rem;
		font-size: 1.5rem;
	}
	h1 + p {
		margin: 0 0 0.75rem;
		font-size: 0.875rem;
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1rem;
		margin-bottom: 0.75rem;
		font-size: 0.9rem;
	}
	table {
		border-collapse: collapse;
		width: 100%;
	}
	th {
		text-align: left;
		font-size: 0.8rem;
		font-weight: 600;
		border-bottom: 1px solid var(--border-strong);
		padding: 0.4rem 0.5rem;
	}
	td {
		border-bottom: 1px solid var(--border);
		padding: 0.45rem 0.5rem;
		vertical-align: top;
	}
	.time {
		white-space: nowrap;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.meta {
		font-size: 0.85rem;
	}
	.meta a {
		color: var(--muted);
	}
	.num {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.income {
		color: var(--green);
	}
	.muted {
		color: var(--muted);
	}
	.pager {
		display: flex;
		gap: 1rem;
		margin: 1rem 0;
	}
</style>

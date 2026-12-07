<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import SearchX from '@lucide/svelte/icons/search-x';
	import { MODE_ICONS } from '#lib/icons.ts';
	import Building from '@lucide/svelte/icons/building';
	import User from '@lucide/svelte/icons/user';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Tag from '@lucide/svelte/icons/tag';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import type { ModeResult } from '#lib/server/modes.ts';
	import { SEARCH_MODES, modeHref } from '#lib/search/modes.ts';
	import { categoryLabel, count, money } from '#lib/format.ts';
	import LocalTime from './LocalTime.svelte';

	let { result }: { result: ModeResult } = $props();
	const noun = $derived(
		{ orgs: ['organization', 'organizations'], users: ['user', 'users'], cards: ['card', 'cards'], grants: ['card grant', 'card grants'] }[
			result.mode
		]
	);
</script>

<form method="GET" action="/" class="search">
	<input type="hidden" name="mode" value={result.mode} />
	<input
		type="search"
		name="q"
		value={result.q}
		placeholder={SEARCH_MODES[result.mode].placeholder}
		aria-label="Search"
		autocomplete="off"
		spellcheck="false"
	/>
	<button type="submit"><Search />Search</button>
</form>

<p class="totals">{count(result.total)} {result.total === 1 ? noun[0] : noun[1]}</p>

{#if result.rows.length}
	<table>
		{#if result.mode === 'orgs'}
			<thead><tr><th><Building size={14} />Name</th><th><Tag size={14} />Category</th><th><MapPin size={14} />Country</th><th class="num">Transactions</th><th class="num">Balance</th></tr></thead>
			<tbody>
				{#each result.rows as o (o.slug)}
					<tr>
						<td><a href="/org/{o.slug}">{o.name}</a></td>
						<td class="muted">{o.category ? categoryLabel(o.category) : ''}</td>
						<td class="muted">{o.country ?? ''}</td>
						<td class="num muted">{o.txns !== null ? count(o.txns) : ''}</td>
						<td class="num">{o.balance !== null ? money(o.balance) : ''}</td>
					</tr>
				{/each}
			</tbody>
		{:else if result.mode === 'users'}
			<thead><tr><th><User size={14} />Name</th><th><Building size={14} />Organizations</th><th class="num">Transactions</th><th class="num">Spent</th></tr></thead>
			<tbody>
				{#each result.rows as u (u.id)}
					<tr>
						<td><a href="/user/{u.id}">{u.name ?? u.id}</a></td>
						<td class="muted">{u.orgs.join(', ')}{#if u.org_count > u.orgs.length}{` and ${count(u.org_count - u.orgs.length)} more`}{/if}</td>
						<td class="num muted">{count(u.txns)}</td>
						<td class="num">{money(u.spent)}</td>
					</tr>
				{/each}
			</tbody>
		{:else if result.mode === 'cards'}
			<thead><tr><th><MODE_ICONS.cards size={14} />Card</th><th><User size={14} />Owner</th><th><Building size={14} />Organization</th><th><Calendar size={14} />Issued</th><th class="num">Spent</th></tr></thead>
			<tbody>
				{#each result.rows as c (c.id)}
					<tr>
						<td>
							{c.name || (c.type ? `${c.type.charAt(0).toUpperCase()}${c.type.slice(1)} card` : 'Card')}
							<div class="meta">{[c.name && c.type, c.status].filter(Boolean).join(', ')}</div>
						</td>
						<td>{#if c.user_id}<a href="/user/{c.user_id}">{c.user_name ?? c.user_id}</a>{:else}{c.user_name ?? ''}{/if}</td>
						<td><a href="/org/{c.org_slug}">{c.org_name}</a></td>
						<td class="muted">{#if c.issued_at}<LocalTime at={c.issued_at} withDate />{/if}</td>
						<td class="num">{money(c.spent)}</td>
					</tr>
				{/each}
			</tbody>
		{:else}
			<thead><tr><th><MODE_ICONS.grants size={14} />Grant</th><th><Building size={14} />Organization</th><th><Calendar size={14} />Created</th><th class="num">Amount</th><th class="num">Left</th></tr></thead>
			<tbody>
				{#each result.rows as g (g.id)}
					<tr>
						<td>
							<a href="/?q={encodeURIComponent(`grant:${g.id}`)}">{g.purpose || 'Card grant'}</a>
							<div class="meta">{[g.recipient && !g.purpose?.includes(g.recipient) && `to ${g.recipient}`, g.status].filter(Boolean).join(', ')}</div>
						</td>
						<td><a href="/org/{g.org_slug}">{g.org_name}</a></td>
						<td class="muted"><LocalTime at={g.created_at} withDate /></td>
						<td class="num">{money(g.amount)}</td>
						<td class="num">{money(g.balance)}</td>
					</tr>
				{/each}
			</tbody>
		{/if}
	</table>

	{#if result.pages > 1}
		<nav class="pager">
			{#if result.page > 1}<a href={modeHref(result.mode, result.q, result.page - 1)}><ChevronLeft />Previous</a>{/if}
			<span>Page {result.page} of {count(result.pages)}</span>
			{#if result.page < result.pages}<a href={modeHref(result.mode, result.q, result.page + 1)}>Next<ChevronRight class="after" /></a>{/if}
		</nav>
	{/if}
{:else}
	<p class="muted"><SearchX />No {noun[1]} match.</p>
{/if}

<style>
	.search {
		display: flex;
		gap: 0.5rem;
	}
	.search input {
		flex: 1;
		font: inherit;
		font-size: 1rem;
		padding: 0.55rem 0.75rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: white;
		min-width: 0;
	}
	.search input:focus {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
		border-color: var(--accent-ink);
	}
	.search button {
		font: inherit;
		font-weight: 600;
		padding: 0.55rem 1.1rem;
		border: 1px solid var(--accent-ink);
		border-radius: 6px;
		background: var(--accent);
		color: var(--accent-ink);
		cursor: pointer;
	}
	.totals {
		margin: 1rem 0 0.5rem;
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
	.meta {
		font-size: 0.85rem;
		color: var(--muted);
	}
	.num {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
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

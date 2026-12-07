<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import SearchX from '@lucide/svelte/icons/search-x';
	import { typeIcon } from '#lib/icons.ts';
	import Building from '@lucide/svelte/icons/building';
	import Shapes from '@lucide/svelte/icons/shapes';
	import User from '@lucide/svelte/icons/user';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Text from '@lucide/svelte/icons/text-align-start';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import type { SearchResult } from '#lib/server/search.ts';
	import { addFilter, type FilterKey } from '#lib/search/query.ts';
	import { count, date, money, signedMoney, typeLabel } from '#lib/format.ts';
	import SyntaxHelp from './SyntaxHelp.svelte';
	import LocalTime from './LocalTime.svelte';

	let {
		result,
		base,
		placeholder = 'Search every public HCB transaction',
		hide = []
	}: {
		result: SearchResult;
		base: string;
		placeholder?: string;
		hide?: ('org' | 'user')[];
	} = $props();

	const p = $derived(result.params);

	function href(over: Partial<{ q: string; sort: string; dir: string; page: number }>) {
		const next = { q: p.q, sort: p.sort, dir: p.dir, page: 1, ...over };
		const sp = new URLSearchParams();
		if (next.q) sp.set('q', next.q);
		if (next.sort !== 'date') sp.set('sort', next.sort);
		if (next.dir !== 'desc') sp.set('dir', next.dir);
		if (next.page > 1) sp.set('page', String(next.page));
		const s = sp.toString();
		return s ? `${base}?${s}` : base;
	}

	const sortHref = (key: string) =>
		href({ sort: key, dir: p.sort === key && p.dir === 'desc' ? 'asc' : 'desc' });
	const sortMark = (key: string) => (p.sort === key ? (p.dir === 'desc' ? ' ↓' : ' ↑') : '');
	const filterHref = (key: FilterKey, value: string) => href({ q: addFilter(p.q, key, value) });

	// Only show the time under the date when it's from about the same day; a
	// transfer created days before it settled would read wrong otherwise.
	const sameDay = (r: { date: string | null; occurred_at: Date | null }) =>
		r.date !== null && r.occurred_at !== null &&
		Math.abs(new Date(r.occurred_at).getTime() - new Date(r.date + 'T12:00:00Z').getTime()) < 36 * 3600 * 1000;

	const facetGroups = $derived(
		[
			{ title: 'Organization', icon: Building, key: 'org' as FilterKey, items: result.facets.org, show: !hide.includes('org') },
			{ title: 'Type', icon: Shapes, key: 'type' as FilterKey, items: result.facets.type, show: true },
			{ title: 'User', icon: User, key: 'user' as FilterKey, items: result.facets.user, show: !hide.includes('user') },
			{ title: 'Month', icon: CalendarDays, key: 'on' as FilterKey, items: result.facets.month, show: true }
		].filter((g) => g.show && g.items.length)
	);
</script>

<form method="GET" action={base} class="search">
	<input type="search" name="q" value={p.q} {placeholder} aria-label="Search" autocomplete="off" spellcheck="false" />
	{#if p.sort !== 'date'}<input type="hidden" name="sort" value={p.sort} />{/if}
	{#if p.dir !== 'desc'}<input type="hidden" name="dir" value={p.dir} />{/if}
	<button type="submit"><Search />Search</button>
</form>
<SyntaxHelp />

{#if result.errors.length}
	<ul class="errors">
		{#each result.errors as e}<li><TriangleAlert />{e}. This filter was ignored.</li>{/each}
	</ul>
{/if}

<p class="totals">
	<strong>{money(Math.abs(result.totals.net))}</strong>
	{result.totals.net < 0 ? 'net out' : 'net in'} across {count(result.totals.count)}
	{result.totals.count === 1 ? 'transaction' : 'transactions'}
	<span class="muted">({money(result.totals.income)} in, {money(Math.abs(result.totals.expense))} out)</span>
	{#if result.totals.feed}
		<br /><span class="muted">
			{count(result.totals.feed)} of these {result.totals.feed === 1 ? 'is' : 'are'} spending seen only in HCB's activity feed, mostly
			card grants. Grants are also counted when they're sent, so totals can count that money twice.
			{#if !/(^|\s)is:feed(\s|$)/.test(p.q)}<a href={href({ q: `${p.q.trim()} -is:feed`.trim() })}>Ledgers only</a>{/if}
		</span>
	{/if}
</p>

<div class="layout">
	<aside>
		{#each facetGroups as g}
			<section>
				<h2><g.icon size={14} />{g.title}</h2>
				<ul>
					{#each g.items as f}
						<li>
							<a href={filterHref(g.key, f.value)} title="{money(f.cents)} net">
								{#if g.key === 'type'}
									{@const I = typeIcon(f.value)}
									<span class="label"><I />{typeLabel(f.value)}</span>
								{:else}
									<span class="label">{f.label || f.value}</span>
								{/if}
								<span class="n">{count(f.count)}</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	</aside>

	<div class="results">
		{#if result.rows.length}
			<table>
				<thead>
					<tr>
						<th><a href={sortHref('date')}><Calendar size={14} />Date{sortMark('date')}</a></th>
						{#if !hide.includes('org')}<th><a href={sortHref('org')}><Building size={14} />Organization{sortMark('org')}</a></th>{/if}
						<th><a href={sortHref('memo')}><Text size={14} />Memo{sortMark('memo')}</a></th>
						{#if !hide.includes('user')}<th><a href={sortHref('user')}><User size={14} />User{sortMark('user')}</a></th>{/if}
						<th class="num"><a href={sortHref('amount')}>Amount{sortMark('amount')}</a></th>
					</tr>
				</thead>
				<tbody>
					{#each result.rows as r (r.id)}
						{@const I = typeIcon(r.type)}
						<tr>
							<td class="date">
								{date(r.date)}
								{#if sameDay(r)}<div class="time"><LocalTime at={r.occurred_at!} /></div>{/if}
							</td>
							{#if !hide.includes('org')}<td><a href="/org/{r.org_slug}">{r.org_name}</a></td>{/if}
							<td class="memo">
								<I /><a href="/txn/{r.id}">{r.memo || '(no memo)'}</a>
								<div class="meta">
									{r.deleted ? 'removed from HCB, ' : ''}{r.feed ? 'from the activity feed, ' : ''}{typeLabel(r.type)}{#if r.pending}, pending{/if}{#if r.beneficiary}, to {r.beneficiary}{/if}{#if r.donor}, from {r.donor}{/if}{#if r.tags.length}, tagged {r.tags.join(', ')}{/if}{#if r.receipt_count}, {r.receipt_count} {r.receipt_count === 1 ? 'receipt' : 'receipts'}{/if}{#if r.comment_count}, {r.comment_count} {r.comment_count === 1 ? 'comment' : 'comments'}{/if}
								</div>
							</td>
							{#if !hide.includes('user')}
								<td>{#if r.user_id}<a href="/user/{r.user_id}">{r.user_name}</a>{/if}</td>
							{/if}
							<td class="num" class:income={r.amount_cents > 0}>{signedMoney(r.amount_cents)}</td>
						</tr>
					{/each}
				</tbody>
			</table>

			{#if result.pages > 1}
				<nav class="pager">
					{#if p.page > 1}<a href={href({ page: p.page - 1 })}><ChevronLeft />Previous</a>{/if}
					<span>Page {p.page} of {count(result.pages)}</span>
					{#if p.page < result.pages}<a href={href({ page: p.page + 1 })}>Next<ChevronRight class="after" /></a>{/if}
				</nav>
			{/if}
		{:else}
			<p class="empty"><SearchX />No transactions match.</p>
		{/if}
	</div>
</div>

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
	.errors {
		margin: 0.75rem 0 0;
		padding: 0.5rem 0.75rem;
		list-style: none;
		background: #fff8e1;
		border: 1px solid #ecd58a;
		border-radius: 6px;
	}
	.totals {
		margin: 1rem 0;
	}
	.muted {
		color: var(--muted);
	}
	.layout {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		gap: 2rem;
		align-items: start;
	}
	aside section + section {
		margin-top: 1.25rem;
	}
	aside h2 {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--muted);
		margin: 0 0 0.35rem;
	}
	aside ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	aside a {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.2rem 0.4rem;
		margin: 0 -0.4rem;
		border-radius: 4px;
		color: inherit;
		text-decoration: none;
	}
	aside a:hover {
		background: var(--accent);
		color: var(--accent-ink);
	}
	aside .label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	aside .n {
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	aside a:hover .n {
		color: inherit;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th {
		text-align: left;
		font-size: 0.8rem;
		font-weight: 600;
		border-bottom: 1px solid var(--border-strong);
		padding: 0.4rem 0.5rem;
		white-space: nowrap;
	}
	th a {
		color: inherit;
		text-decoration: none;
	}
	th a:hover {
		text-decoration: underline;
	}
	td {
		border-bottom: 1px solid var(--border);
		padding: 0.45rem 0.5rem;
		vertical-align: top;
	}
	td a {
		color: inherit;
		text-decoration: none;
	}
	td a:hover {
		text-decoration: underline;
	}
	.date {
		white-space: nowrap;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.time {
		font-size: 0.8rem;
	}
	.memo a {
		text-decoration: none;
		font-weight: 500;
	}
	.memo a:hover {
		text-decoration: underline;
	}
	.meta {
		font-size: 0.8rem;
		color: var(--muted);
		margin-top: 0.1rem;
	}
	.num {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.income {
		color: var(--green);
	}
	.pager {
		display: flex;
		gap: 1rem;
		justify-content: center;
		margin: 1.25rem 0;
		color: var(--muted);
	}
	.empty {
		color: var(--muted);
		padding: 2rem 0;
	}
	@media (max-width: 800px) {
		.layout {
			grid-template-columns: 1fr;
		}
		aside {
			order: 2;
		}
	}
</style>

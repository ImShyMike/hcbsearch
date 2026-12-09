<script lang="ts">
	import UserLink from './UserLink.svelte';
	import Avatar from './Avatar.svelte';
	import Pager from './Pager.svelte';
	import type { Snippet } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import Receipt from '@lucide/svelte/icons/receipt';
	import { typeIcon } from '#lib/icons.ts';
	import type { SearchResult } from '#lib/server/search.ts';
	import { addFilter, dateSpanDays, filterTokens, tokenize, withoutToken, type FilterKey } from '#lib/search/query.ts';
	import { count, date, money, signedMoney, statusTone, txnClass, typeLabel } from '#lib/format.ts';
	import SyntaxHelp from './SyntaxHelp.svelte';
	import SearchSuggest from './SearchSuggest.svelte';
	import LocalTime from './LocalTime.svelte';
	import { hoverTime } from '#lib/timecard.svelte.ts';

	let {
		result,
		base,
		placeholder = 'Search every public HCB transaction',
		hide = [],
		keep = {},
		flip = false,
		highlight = null,
		before
	}: {
		result: SearchResult;
		base: string;
		/** Other URL parameters the page needs, kept on every link. */
		keep?: Record<string, string>;
		placeholder?: string;
		hide?: ('org' | 'user')[];
		/** Totals from the other side of each transaction, for a page about the org at the other end. */
		flip?: boolean;
		/** A transaction to mark and scroll to, by id. */
		highlight?: string | null;
		/** Shown between the search box and the transactions. */
		before?: Snippet;
	} = $props();

	const p = $derived(result.params);
	// The #t- link scrolls there on load, but charts above can still change height after that.
	$effect(() => {
		if (highlight) document.getElementById(`t-${highlight}`)?.scrollIntoView({ block: 'center' });
	});
	const net = $derived(flip ? -result.totals.net : result.totals.net);
	const moneyIn = $derived(flip ? Math.abs(result.totals.expense) : result.totals.income);
	const moneyOut = $derived(flip ? result.totals.income : Math.abs(result.totals.expense));
	const FACET_PREVIEW = 5;
	let expanded = $state<Record<string, boolean>>({});
	let showFilters = $state(false);

	function href(over: Partial<{ q: string; sort: string; dir: string; page: number }>) {
		const next = { q: p.q, sort: p.sort, dir: p.dir, page: 1, ...over };
		const sp = new URLSearchParams(keep);
		if (next.q) sp.set('q', next.q);
		if (next.sort !== 'date') sp.set('sort', next.sort);
		if (next.dir !== 'desc') sp.set('dir', next.dir);
		if (next.page > 1) sp.set('page', String(next.page));
		const s = sp.toString();
		if (!s && base === '/') return '/?mode=transactions'; // bare / is the front page
		return s ? `${base}?${s}` : base;
	}

	const sortHref = (key: string) => href({ sort: key, dir: p.sort === key && p.dir === 'desc' ? 'asc' : 'desc' });
	const sortMark = (key: string) => (p.sort === key ? (p.dir === 'desc' ? ' ↓' : ' ↑') : '');
	const ariaSort = (key: string) => (p.sort === key ? (p.dir === 'desc' ? 'descending' : 'ascending') : undefined);
	const filterHref = (key: FilterKey, value: string) => href({ q: addFilter(p.q, key, value) });

	const applied = $derived(filterTokens(p.q));
	const cleared = $derived(applied.reduce((q, a) => withoutToken(q, a.token), p.q));
	const feedHidden = $derived(tokenize(p.q).includes('-is:feed'));
	const feedOnly = $derived(tokenize(p.q).includes('is:feed'));
	const appliedLabel = (a: (typeof applied)[number]) =>
		`${a.filter.neg ? 'not ' : ''}${a.filter.key}: ${a.filter.key === 'type' ? typeLabel(a.filter.value) : a.filter.value}`;

	// A row shows its local day and time when that moment is from about the same day as
	// HCB's date; a transfer created days before it settled would read wrong otherwise,
	// so those keep HCB's date alone.
	const sameDay = (r: { date: string | null; occurred_at: Date | null }) =>
		r.date !== null &&
		r.occurred_at !== null &&
		Math.abs(new Date(r.occurred_at).getTime() - new Date(r.date + 'T12:00:00Z').getTime()) < 36 * 3600 * 1000;

	const facetGroups = $derived(
		[
			{ title: 'Organization', key: 'org' as FilterKey, items: result.facets.org, show: !hide.includes('org') },
			{ title: 'Type', key: 'type' as FilterKey, items: result.facets.type, show: true },
			{ title: 'Status', key: 'status' as FilterKey, items: result.facets.status, show: result.facets.status.length > 1 },
			{ title: 'User', key: 'user' as FilterKey, items: result.facets.user, show: !hide.includes('user') },
			// Not worth picking from inside a single week or month.
			{ title: 'Month', key: 'on' as FilterKey, items: result.facets.month, show: result.facets.month.length > 1 && (dateSpanDays(p.q) ?? Infinity) > 31 }
		].filter((g) => g.show && g.items.length)
	);
	const showFacets = $derived(facetGroups.length > 0);
</script>

<form method="GET" action={base} class="searchbar">
	<SearchSuggest value={p.q} {placeholder} scoped={base !== '/'} scope={'exact' in keep ? `${base}?exact` : base} typeToSearch={base === '/'} />
	{#if p.sort !== 'date'}<input type="hidden" name="sort" value={p.sort} />{/if}
	{#if p.dir !== 'desc'}<input type="hidden" name="dir" value={p.dir} />{/if}
	{#each Object.entries(keep) as [name, value] (name)}<input type="hidden" {name} {value} />{/each}
	<button type="submit" class="button">Search</button>
</form>
<SyntaxHelp scoped={base !== '/'} />

{#if result.errors.length}
	<div class="notice">
		{#each result.errors as e}<p><TriangleAlert />{e}. This filter was ignored.</p>{/each}
	</div>
{/if}

{#if applied.length}
	<p class="applied">
		<span class="muted">Filters</span>
		{#each applied as a, i (i)}
			<a href={href({ q: withoutToken(p.q, a.token) })} title="Remove {a.token}">{appliedLabel(a)}<X class="after" size={14} /></a>
		{/each}
		<a href={href({ q: cleared })} class="clear">Clear</a>
	</p>
{/if}

{@render before?.()}

<div class="summary">
	<p>
		<strong class="figure">{money(Math.abs(net))}</strong>
		{net < 0 ? 'net out' : 'net in'} across {count(result.totals.count)}
		{result.totals.count === 1 ? 'transaction' : 'transactions'}
		<span class="muted">(<span class="income">{money(moneyIn)}</span> in, {money(moneyOut)} out)</span>
	</p>
	{#if feedHidden}
		<p class="muted">Card transactions from the activity feed are hidden. <a href={href({ q: withoutToken(p.q, '-is:feed') })}>Show them</a></p>
	{:else if result.totals.feed && !feedOnly}
		<p class="muted">
			Includes {count(result.totals.feed)}
			{result.totals.feed === 1 ? 'card transaction' : 'card transactions'} from the activity feed. Most are spending from card grants, so the
			grant money may be counted twice. <a href={href({ q: `${p.q.trim()} -is:feed`.trim() })}>Hide them</a>
		</p>
	{/if}
	{#if showFacets}
		<button type="button" class="filters-toggle" aria-expanded={showFilters} aria-controls="facets" onclick={() => (showFilters = !showFilters)}>
			<SlidersHorizontal />Filters
		</button>
	{/if}
</div>

<div class="layout" class:with-facets={showFacets}>
	{#if showFacets}
		<aside id="facets" class:open={showFilters} aria-label="Narrow down">
			{#each facetGroups as g (g.key)}
				{@const more = g.items.length > FACET_PREVIEW}
				{@const shown = more && !expanded[g.key] ? g.items.slice(0, FACET_PREVIEW) : g.items}
				<section>
					<h2>{g.title}</h2>
					<ul>
						{#each shown as f (f.value)}
							<li>
								<a href={filterHref(g.key, f.value)} title="{money(f.cents)} net">
									{#if g.key === 'type'}
										{@const I = typeIcon(f.value)}
										<span class="label"><I />{typeLabel(f.value)}</span>
									{:else if g.key === 'status'}
										<span class="label">{f.value.replace(/_/g, ' ')}</span>
									{:else}
										<span class="label">{f.label || f.value}</span>
									{/if}
									<span class="n">{count(f.count)}</span>
								</a>
							</li>
						{/each}
					</ul>
					{#if more}
						<button type="button" class="more" onclick={() => (expanded[g.key] = !expanded[g.key])}>
							{expanded[g.key] ? 'Fewer' : `${g.items.length - FACET_PREVIEW} more`}
						</button>
					{/if}
				</section>
			{/each}
		</aside>
	{/if}

	<div class="results">
		{#if result.rows.length}
			<div class="scroll">
				<table class="txns">
					<thead>
						<tr>
							<th aria-sort={ariaSort('date')}><a href={sortHref('date')}>Date{sortMark('date')}</a></th>
							{#if !hide.includes('org')}<th aria-sort={ariaSort('org')}><a href={sortHref('org')}>Organization{sortMark('org')}</a></th>{/if}
							<th aria-sort={ariaSort('memo')}><a href={sortHref('memo')}>Memo{sortMark('memo')}</a></th>
							{#if !hide.includes('user')}<th aria-sort={ariaSort('user')}><a href={sortHref('user')}>User{sortMark('user')}</a></th>{/if}
							<th class="num" aria-sort={ariaSort('amount')}><a href={sortHref('amount')}>Amount{sortMark('amount')}</a></th>
						</tr>
					</thead>
					<tbody>
						{#each result.rows as r (r.id)}
							{@const I = typeIcon(r.type)}
							<tr class={[txnClass(r), r.id === highlight && 'at']} id={r.id === highlight ? `t-${r.id}` : undefined}>
								<td class="date" {...sameDay(r) ? hoverTime(r.occurred_at) : {}}>
									{#if sameDay(r)}
										<LocalTime at={r.occurred_at!} dateOnly hover={false} />
										<span class="time"><LocalTime at={r.occurred_at!} hover={false} /></span>
									{:else}
										{date(r.date)}
									{/if}
								</td>
								{#if !hide.includes('org')}<td class="org"><a href="/org/{r.org_slug}"><Avatar src={r.org_logo} name={r.org_name} kind="org" label={r.org_name} /></a></td>{/if}
								<td class="memo">
									<I /><a href="/txn/{r.id}">{r.memo || '(no memo)'}</a>
									<div class="meta">
										{r.deleted ? 'removed from HCB, ' : ''}{r.feed ? 'from the activity feed, ' : ''}{r.canceled ? 'canceled grant, ' : ''}{typeLabel(r.type)}{#if r.recurring}, monthly{/if}{#if r.pending}, pending{/if}{#if r.status && statusTone(r.status) && !(r.pending && r.status === 'pending')}, <a href={filterHref('status', r.status)}>{r.status.replace(/_/g, ' ')}</a>{/if}{#if r.beneficiary}, to {r.beneficiary}{/if}{#if r.donor}, from {r.donor}{/if}{#if r.tags.length}, tagged {r.tags.join(', ')}{/if}{#if r.category_slug && r.category_label}, <a href={filterHref('category', r.category_slug)}>{r.category_label}</a>{/if}{#if r.receipt_count}, {r.receipt_count} {r.receipt_count === 1 ? 'receipt' : 'receipts'}{:else if r.receipts_missing}, missing receipt{/if}{#if r.comment_count}, {r.comment_count} {r.comment_count === 1 ? 'comment' : 'comments'}{/if}
									</div>
								</td>
								{#if !hide.includes('user')}
									<td class="user">{#if r.user_id}<UserLink id={r.user_id} name={r.user_name} photo={r.user_photo} />{/if}</td>
								{/if}
								<td class="num amount" class:income={r.amount_cents > 0}>
									<!-- Like HCB's list: a receipt with lines has one, a blank red one is missing one. The second line says it in words. -->
									{#if r.receipt_count}<span class="receipt" title="{r.receipt_count} {r.receipt_count === 1 ? 'receipt' : 'receipts'}"><ReceiptText size={14} /></span
										>{:else if r.receipts_missing}<span class="receipt missing" title="Missing receipt"><Receipt size={14} /></span>{/if}{signedMoney(r.amount_cents)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			{#if result.pages > 1}
				<Pager page={p.page} pages={result.pages} href={(page) => href({ page })} />
			{/if}
		{:else}
			<div class="empty">
				<p>No transactions match.</p>
				{#if applied.length}
					<p><a href={href({ q: cleared })}>Search without filters</a></p>
				{:else if p.q}
					<p>Try fewer words, or open Search syntax above for filters like <code>org:</code> and <code>amount:</code>.</p>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.notice p {
		margin: 0;
	}
	.applied {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.3rem 1rem;
		margin: 0.9rem 0 0;
		font-size: var(--fs-sm);
	}
	.applied .clear {
		color: var(--muted);
	}
	.summary {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 1.5rem;
		margin: 1rem 0;
	}
	.summary p {
		margin: 0.15rem 0;
		flex-basis: 100%;
	}
	.summary .figure {
		font-size: var(--fs-lg);
		font-variant-numeric: tabular-nums;
	}
	.summary p.muted {
		font-size: var(--fs-sm);
	}
	.filters-toggle {
		display: none;
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
	}
	.layout.with-facets {
		grid-template-columns: 200px minmax(0, 1fr);
		gap: 2rem;
	}
	aside section + section {
		margin-top: 1.25rem;
	}
	aside h2 {
		font-size: var(--fs-xs);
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
		color: var(--text);
		font-size: var(--fs-sm);
		text-decoration: none;
	}
	aside a:hover {
		background: var(--hover);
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
	.more,
	.filters-toggle {
		font: inherit;
		font-size: var(--fs-sm);
		color: var(--accent-ink);
		background: none;
		border: 0;
		padding: 0.2rem 0;
		cursor: pointer;
	}
	.more:hover {
		text-decoration: underline;
	}
	th a {
		text-decoration: none;
	}
	th a:hover {
		text-decoration: underline;
	}
	.time {
		display: block;
		font-size: var(--fs-xs);
	}
	.receipt :global(.icon) {
		margin-right: 0.35em;
		vertical-align: -0.15em;
	}
	.receipt.missing :global(.icon) {
		color: var(--red);
	}
	.memo a {
		font-weight: 600;
	}
	.empty p {
		margin: 0 0 0.5rem;
	}

	@media (max-width: 720px) {
		.filters-toggle {
			display: inline-flex;
			align-items: center;
			border: 1px solid var(--border-strong);
			border-radius: 6px;
			padding: 0.3rem 0.6rem;
			margin-top: 0.5rem;
		}
		.layout.with-facets {
			grid-template-columns: minmax(0, 1fr);
			gap: 0;
		}
		aside {
			display: none;
			padding: 0.75rem 0 1rem;
			margin-bottom: 1rem;
			border-bottom: 1px solid var(--border);
		}
		aside.open {
			display: block;
		}
		/* Two-line rows: memo and amount, then date, organization and user. Not table rows anymore, so
		   their padding and tint fill the whole row. */
		.txns,
		.txns tbody {
			display: block;
		}
		.txns thead {
			display: none;
		}
		.txns tbody tr {
			display: flex;
			flex-wrap: wrap;
			column-gap: 0.75rem;
			/* Room to tap the organization without hitting a link on the line above. */
			row-gap: 0.35rem;
			padding: 0.55rem 0.5rem;
			border-bottom: 1px solid var(--border);
		}
		/* The cells drop their backgrounds here, so the row carries the tint. */
		.txns tbody tr:global(.tone-in) {
			background: var(--row-in);
		}
		.txns tbody tr:global(.tone-out) {
			background: var(--row-out);
		}
		.txns tbody tr:global(.tone-wait) {
			background: var(--row-wait);
		}
		.txns tbody tr::after {
			content: '';
			order: 3;
			flex-basis: 100%;
		}
		.txns td {
			padding: 0;
			border: 0;
			background: none !important;
		}
		.txns .memo {
			order: 1;
			flex: 1 1 0;
			min-width: 0;
		}
		.txns .amount {
			order: 2;
		}
		.txns .date,
		.txns .org,
		.txns .user {
			order: 4;
			font-size: var(--fs-sm);
			color: var(--muted);
		}
		.txns .date .time {
			display: none;
		}
		.txns .user:empty {
			display: none;
		}
	}
	/* The transaction a link pointed at. The outline leaves its money-in or money-out tint alone. */
	.txns tbody tr.at {
		outline: 2px solid var(--accent-ink);
		outline-offset: -2px;
		scroll-margin-block: 30vh;
	}
</style>

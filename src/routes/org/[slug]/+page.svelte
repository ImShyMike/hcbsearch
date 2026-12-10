<script lang="ts">
	import FeedLink from '#lib/components/FeedLink.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import Snowflake from '@lucide/svelte/icons/snowflake';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Tabs from '#lib/components/Tabs.svelte';
	import SearchView from '#lib/components/SearchView.svelte';
	import ActivityCalendar from '#lib/components/ActivityCalendar.svelte';
	import FlowChart from '#lib/components/FlowChart.svelte';
	import SpendTreemap from '#lib/components/SpendTreemap.svelte';
	import MonthChart from '#lib/components/MonthChart.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import GrantTable from '#lib/components/GrantTable.svelte';
	import PaymentTable from '#lib/components/PaymentTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import { categoryLabel, count, date, hcbOrgUrl, money } from '#lib/format.ts';
	import { addFilter, filterToken } from '#lib/search/query.ts';
	import { periodFilter } from '#lib/months.ts';
	import { img } from '#lib/image.ts';
	import { markdownBlocks, markdownText } from '#lib/markdown.ts';
	import { page } from '$app/state';
	let { data } = $props();
	// Sponsors whose invoices are showing.
	let opened = $state<Record<string, boolean>>({});
	const invoicesOf = $derived(Map.groupBy(data.invoices, (i) => i.sponsor_id));
	const donationsOf = $derived(Map.groupBy(data.donations, (d) => d.donor_id));
	const monthOf = (d: Date) => new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
	const named = $derived(data.donors.filter((d) => !d.anonymous).length);
	// "Monthly since" while monthly donations still come in, else when they ran.
	function monthlyNote(d: { monthly_first: Date | null; monthly_last: Date | null }) {
		if (!d.monthly_first || !d.monthly_last) return null;
		const from = monthOf(d.monthly_first);
		const to = monthOf(d.monthly_last);
		if (Date.now() - new Date(d.monthly_last).getTime() < 35 * 86_400_000) return `Monthly since ${from}`;
		// A single monthly donation that stopped long ago says nothing worth noting.
		return from === to ? null : `Gave monthly, ${from} to ${to}`;
	}
	function donationNote(d: { recurring: boolean; status: string | null }) {
		const state = d.status === 'refunded' ? 'refunded' : d.status === 'in_transit' ? 'pending' : null;
		if (d.recurring) return state ? `Monthly (${state})` : 'Monthly';
		return state ? state.charAt(0).toUpperCase() + state.slice(1) : '';
	}
	const invoiceStatus = (s: string | null) => (s === 'void' ? 'Void (canceled)' : s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
	const day = (d: Date | null) => (d ? date(new Date(d).toISOString().slice(0, 10)) : '');
	const org = $derived(data.org);
	// Long messages show their first paragraphs until opened.
	const messageBlocks = $derived(org.message ? markdownBlocks(org.message) : []);
	const previewBlocks = $derived.by(() => {
		let total = 0;
		const n = messageBlocks.findIndex((b) => (total += b.length) >= 280);
		return n === -1 ? messageBlocks.length : n + 1;
	});
	let messageOpenFor = $state<string | null>(null);
	const messageOpen = $derived(messageOpenFor === org.slug);

	const crumbs = $derived([
		{ href: '/?mode=orgs', label: 'Organizations' },
		...(data.parent ? [{ href: `/org/${data.parent.slug}`, label: data.parent.name }] : [])
	]);
	const spent = $derived(
		org.total_raised_cents !== null && org.balance_cents !== null && org.total_raised_cents >= org.balance_cents
			? org.total_raised_cents - org.balance_cents
			: null
	);
	// How far money in on the chart is from HCB's own total.
	const chartGap = $derived(
		org.total_raised_cents === null ? 0 : data.months.reduce((n, m) => n + m.inflow, 0) - org.total_raised_cents
	);
	const figures = $derived(
		[
			org.balance_cents !== null && { label: 'Balance', value: money(org.balance_cents) },
			org.total_raised_cents !== null && { label: 'Raised', value: money(org.total_raised_cents) },
			// HCB's total expenses: everything raised that isn't in the balance anymore.
			spent !== null && { label: 'Spent', value: money(spent) },
			// Money on its way in that hasn't landed in the balance yet. Zero for almost every org.
			!!org.incoming_balance_cents && { label: 'Incoming', value: money(org.incoming_balance_cents) },
			// HCB's fee taken from the balance but not charged yet. Zero for almost every org.
			!!org.fee_balance_cents && org.fee_balance_cents > 0 && { label: 'HCB fee owed', value: money(org.fee_balance_cents) },
			data.monthly > 0 && { label: 'Monthly donors', value: count(data.monthly), href: `/org/${org.slug}?tab=donors` }
		].filter((f) => f !== false)
	);
	const flag = (cc: string | null) =>
		cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
	const unixDay = (t: number | null) => (t ? date(new Date(t * 1000).toISOString().slice(0, 10)) : '');
	const host = (u: string) => {
		try {
			const url = new URL(u);
			return (url.host + url.pathname).replace(/^www\./, '').replace(/\/$/, '');
		} catch {
			return u;
		}
	};
	const finesHref = (p: number, matched: boolean) => {
		const q = new URLSearchParams({ tab: 'deleted' });
		if (matched) q.set('matched', '');
		if (p > 1) q.set('page', String(p));
		return `/org/${org.slug}?${q}`.replace('matched=', 'matched');
	};
	const onlyMatched = $derived(page.url.searchParams.has('matched'));
	const tabHref = (tab: string) => (tab === 'transactions' ? `/org/${org.slug}` : `/org/${org.slug}?tab=${tab}`);
	const tabs = $derived(
		[
			{ key: 'transactions', label: 'Transactions', count: data.txns, show: true },
			{ key: 'charts', label: 'Charts', count: null, show: data.txns > 0 },
			{ key: 'grants', label: 'Card grants', count: data.grants.total, show: data.grants.total > 0 },
			{ key: 'cards', label: 'Cards', count: data.cards.total, show: data.cards.total > 0 },
			{ key: 'payments', label: 'Payments', count: data.payments.total, show: data.payments.total > 0 },
			{ key: 'donors', label: 'Donors', count: data.donorCount.named, show: data.donorCount.named > 0 || data.donorCount.anonymous },
			{ key: 'sponsors', label: 'Sponsors', count: data.sponsors.length, show: data.sponsors.length > 0 },
			{ key: 'members', label: 'Members', count: data.members.length, show: data.members.length > 0 },
			{ key: 'activity', label: 'Activity', count: data.activity.total, show: data.activity.total > 0 },
			{ key: 'suborgs', label: 'Sub-orgs', count: data.children.length, show: data.children.length > 0 },
			{ key: 'records', label: 'Failed payments', count: data.failed.total, show: data.failed.total > 0 },
			{ key: 'deleted', label: 'Deleted projects', count: data.fines?.projects ?? null, show: data.isFines }
		]
			.filter((t) => t.show || t.key === data.tab)
			.map((t) => ({ href: tabHref(t.key), label: t.label, count: t.count, current: t.key === data.tab }))
	);
</script>

<!-- Page links under a tab's list. Page 1 keeps the tab's plain address. -->
{#snippet pager(list: { page: number; pages: number })}
	{#if list.pages > 1}<Pager page={list.page} pages={list.pages} href={(p) => (p > 1 ? `${tabHref(data.tab)}&page=${p}` : tabHref(data.tab))} />{/if}
{/snippet}

<Meta
	title={org.name}
	description={org.description || (org.message && markdownText(org.message).slice(0, 200)) || `Public transactions of ${org.name} on HCB.`}
	image="/og/org/{org.slug}"
/>
<svelte:head><link rel="alternate" type="application/atom+xml" title="{org.name} transactions" href="/org/{org.slug}/feed.atom" /></svelte:head>

<PageHeader title={org.name} {crumbs} image={org.logo} {figures}>
	{#snippet facts()}
		{#if org.category}{categoryLabel(org.category)} · {/if}
		{#if org.country}{org.country} · {/if}
		<a href={hcbOrgUrl(org.slug)} rel="noopener" target="_blank">View on HCB<ExternalLink class="after" size={13} /></a>
		{#if org.website} · <a href={org.website} rel="noopener nofollow" target="_blank">Website<ExternalLink class="after" size={13} /></a>{/if}
		· <FeedLink href="/org/{org.slug}/feed.atom" title="Follow new transactions in a feed reader or with Slack's /feed" />
	{/snippet}
	{#if org.description}<p class="description">{org.description}</p>{/if}
	{#if messageBlocks.length}
		<div class="message" id="org-message">
			<!-- Escaped and built by markdownBlocks, so no HTML from the message gets through. -->
			{#each messageOpen ? messageBlocks : messageBlocks.slice(0, previewBlocks) as b, i (i)}{@html b.html}{/each}
		</div>
		{#if previewBlocks < messageBlocks.length}
			<button type="button" class="show-all" aria-expanded={messageOpen} aria-controls="org-message" onclick={() => (messageOpenFor = messageOpen ? null : org.slug)}>
				{messageOpen ? 'Show less' : 'Show all'}
			</button>
		{/if}
	{/if}
	{#if org.frozen}<p class="notice"><Snowflake />This organization's funds are frozen.</p>{/if}
	{#if org.demo_mode && !org.stale}<p class="notice"><TriangleAlert />A demo account on HCB, not set up yet.</p>
	{:else if !org.listed && !org.stale}<p class="notice"><TriangleAlert />Public on HCB but not listed in its directory.</p>{/if}
	{#if org.stale}<p class="notice"><TriangleAlert />No longer listed publicly on HCB. What's below may be out of date.</p>{/if}
	{#if !org.txn_crawled_at}<p class="notice"><TriangleAlert />This organization's transactions aren't here yet.</p>{/if}
</PageHeader>

{#if data.months.length >= 3}
	<section class="money">
		<MonthChart months={data.months} unit={data.unit} href={(m) => `/org/${org.slug}?q=${encodeURIComponent(periodFilter(m, data.unit))}`} />
		<!-- Only when it's off by enough to see: money still on its way in leaves small gaps. -->
		{#if Math.abs(chartGap) >= Math.max(10_000, (org.total_raised_cents ?? 0) / 100)}
			<p class="muted gap">Money in on the chart adds up to {money(Math.abs(chartGap))} {chartGap < 0 ? 'less' : 'more'} than Raised.</p>
		{/if}
	</section>
{/if}

<Tabs {tabs} label="{org.name} sections" />

{#if data.tab === 'transactions' && data.result}
	<SearchView result={data.result} base="/org/{org.slug}" placeholder="Search {org.name}" hide={['org']} highlight={data.at} />
{:else if data.tab === 'charts' && data.flows}
	<h2>Where the money comes from and goes</h2>
	<FlowChart
		inflows={data.flows.in}
		outflows={data.flows.out}
		center={org.name}
		href={(type, side) => `/org/${org.slug}?q=${encodeURIComponent(`type:${type} is:${side === 'in' ? 'income' : 'expense'}`)}`}
	/>
	{#if data.spend?.merchants.length}
		<h2>Card spending by merchant</h2>
		<SpendTreemap {...data.spend} href={(name) => `/org/${org.slug}?q=${encodeURIComponent(filterToken('merchant', name))}`} />
	{/if}
	{#if data.days?.days.length}
		<h2>Transactions per day</h2>
		<ActivityCalendar days={data.days.days} end={data.days.end} href={(d) => `/org/${org.slug}?q=${encodeURIComponent(`on:${d}`)}`} />
	{/if}
{:else if data.tab === 'grants'}
	<GrantTable rows={data.grants.rows} />
	{@render pager(data.grants)}
{:else if data.tab === 'cards'}
	<RecordTable rows={data.cards.rows} />
	{@render pager(data.cards)}
{:else if data.tab === 'payments'}
	<p class="muted">
		ACH transfers, checks, wires and other payments, including ones that were rejected or canceled and never became a transaction.
	</p>
	<PaymentTable rows={data.payments.rows} />
	{@render pager(data.payments)}
{:else if data.tab === 'donors'}
	<p class="muted">Who gave to this organization, biggest givers first. Open a donor to see their donations.</p>
	<div class="scroll">
		<table class="donors">
			<thead>
				<tr>
					<th>Donor</th>
					<th class="num">Donations</th>
					<th class="num">Total</th>
					<th>Last donation</th>
				</tr>
			</thead>
			<tbody>
				{#each data.donors as d (d.id)}
					{@const shown = opened[d.id] ?? false}
					{@const list = donationsOf.get(d.id) ?? []}
					{@const note = d.anonymous ? 'Donors who hid their names, counted together' : monthlyNote(d)}
					<tr class:anon={d.anonymous}>
						<td class="sponsor">
							<button type="button" class="expand" aria-expanded={shown} onclick={() => (opened[d.id] = !shown)}>
								<ChevronRight size={14} />{#if d.avatar && !d.anonymous}<img class="avatar" src={img(d.avatar)} alt="" width="20" height="20" loading="lazy" />{/if}{d.anonymous ? 'Anonymous donors' : d.name}
								{#if note}<span class="monthly">{note}</span>{/if}
							</button>
						</td>
						<td class="num">{count(d.donations)}</td>
						<td class="num">{money(d.total)}</td>
						<td class="date">{day(d.last)}</td>
					</tr>
					{#if shown}
						<tr class="items">
							<td colspan="4">
								<ul>
									{#each list as x (x.id)}
										<li class:muted={x.status === 'refunded'}>
											<span class="date">{day(x.happened_at)}</span>
											<span>{donationNote(x)}</span>
											<span class="num">{money(x.amount_cents)}</span>
											<span>{#if x.txn_id}<a href="/txn/{x.txn_id}">Transaction</a>{/if}</span>
										</li>
									{/each}
								</ul>
								{#if list.length >= 50}<p class="muted more-items">The newest {list.length}.</p>{/if}
							</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	</div>
	{#if data.donorCount.named > named}<p class="muted gap">The {named} who gave the most, of {count(data.donorCount.named)}.</p>{/if}
{:else if data.tab === 'sponsors'}
	<p class="muted">Who this organization sent invoices to. Open a sponsor to see its invoices.</p>
	<div class="scroll">
		<table>
			<thead>
				<tr>
					<th>Sponsor</th>
					<th class="num">Invoices</th>
					<th class="num">Paid</th>
					<th class="num">Open</th>
					<th class="num">Void</th>
					<th>Last invoice</th>
				</tr>
			</thead>
			<tbody>
				{#each data.sponsors as s (s.id)}
					{@const shown = opened[s.id] ?? false}
					<tr>
						<td class="sponsor">
							<button type="button" class="expand" aria-expanded={shown} onclick={() => (opened[s.id] = !shown)}>
								<ChevronRight size={14} />{s.name}
							</button>
						</td>
						<td class="num">{count(s.invoices)}</td>
						<td class="num">{s.paid ? money(s.paid) : ''}</td>
						<td class="num">{s.open ? money(s.open) : ''}</td>
						<td class="num muted">{s.void ? money(s.void) : ''}</td>
						<td class="date">{day(s.last)}</td>
					</tr>
					{#if shown}
						<tr class="items">
							<td colspan="6">
								<ul>
									{#each invoicesOf.get(s.id) ?? [] as i (i.id)}
										<li class:muted={i.status === 'void'}>
											<span class="date">{day(i.happened_at)}</span>
											<span>{invoiceStatus(i.status)}</span>
											<span class="num">{money(i.amount_cents)}</span>
											<span>{#if i.txn_id}<a href="/txn/{i.txn_id}">Transaction</a>{/if}</span>
										</li>
									{/each}
								</ul>
								{#if s.txns}
									<a class="all" href="/org/{org.slug}?q={encodeURIComponent(addFilter('', 'sponsor', s.name))}">Search its paid invoices</a>
								{/if}
							</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	</div>
{:else if data.tab === 'members'}
	<ul class="names">
		{#each data.members as m (m.id)}
			<li>
				<a href="/user/{m.id}">
					{#if m.photo}<img src={img(m.photo)} alt="" width="24" height="24" loading="lazy" />{/if}{m.full_name ?? m.id}
				</a>
				{#if m.admin}<span class="badge">HCB admin</span>{:else if m.auditor}<span class="badge">HCB auditor</span>{/if}
			</li>
		{/each}
	</ul>
{:else if data.tab === 'activity'}
	<ActivityList rows={data.activity.rows} show={['user', 'txn']} />
	{@render pager(data.activity)}
{:else if data.tab === 'suborgs'}
	<ul class="names">
		{#each data.children as c (c.slug)}
			<li>
				<a href="/org/{c.slug}">
					{#if c.logo}<img class="logo" src={img(c.logo)} alt="" width="24" height="24" loading="lazy" />{:else}<span class="logo" aria-hidden="true">{c.name.charAt(0)}</span>{/if}{c.name}
				</a>
				{#if c.tags.length}<span class="tags">{c.tags.join(', ')}</span>{/if}
			</li>
		{/each}
	</ul>
{:else if data.tab === 'records'}
	<p class="muted">Payments that were canceled, rejected or returned, so they never reached the ledger.</p>
	<RecordTable rows={data.failed.rows} />
	{@render pager(data.failed)}
{:else if data.tab === 'deleted'}
	{#if !data.fines}
		<p class="empty">Couldn't reach <a href="https://otter.shymike.dev" rel="noopener" target="_blank">Otter</a> for the deleted projects. Try again in a bit.</p>
	{:else}
		<div class="fines-head">
			<p class="muted">
				When a project a YSWS paid out for gets deleted, the program pays a fine here. {count(data.fines.matched)} of {count(data.fines.total)} fines
				are matched to {count(data.fines.projects)} deleted projects by
				<a href="https://otter.shymike.dev" rel="noopener" target="_blank">Otter</a>. Negative amounts are fines paid back.
			</p>
			<a class="toggle" href={finesHref(1, !onlyMatched)}>{onlyMatched ? 'Show all fines' : 'Only fines with projects'}</a>
		</div>
		{#each data.fines.rows as f (f.transaction_id)}
			{@const back = f.amount_cents < 0}
			<section class="fine" class:back>
				<header>
					<span class="dot" aria-hidden="true"></span>
					<div class="who">
						<strong>{f.ysws ?? f.memo}</strong>
						<span class="muted">{date(f.date)} · {f.memo}</span>
					</div>
					<div class="amt">
						<span class="num">{money(f.amount_cents)}</span>
						<span class="muted">
							{#if back}Paid back{:else if f.projects.length}{f.projects.length} project{f.projects.length === 1 ? '' : 's'} deleted{:else}No match{/if}
							· <a href="/txn/{f.transaction_id}">Transaction</a>
						</span>
					</div>
				</header>
				{#if f.projects.length}
					<div class="scroll">
						<table class="deleted">
							<thead>
								<tr>
									<th>Project</th>
									<th>Code</th>
									<th>Demo</th>
									<th class="num">Hours</th>
									<th>Country</th>
									<th>Approved</th>
								</tr>
							</thead>
							<tbody>
								{#each f.projects as p (p.id)}
									<tr>
										<td class="desc">
											<span class="text">{p.description?.trim() || 'No description'}</span>
											{#if p.github_username || p.display_name}<div class="meta muted">by {p.display_name ?? p.github_username}</div>{/if}
										</td>
										<td class="link">
											{#if p.code_url}<a href={p.code_url} rel="noopener nofollow" target="_blank">{host(p.code_url)}</a>{/if}
											{#if p.archived_repo}<div class="meta"><a href={p.archived_repo} rel="noopener nofollow" target="_blank">archive</a></div>{/if}
										</td>
										<td class="link">
											{#if p.demo_url}<a href={p.demo_url} rel="noopener nofollow" target="_blank">{host(p.demo_url)}</a>{/if}
											{#if p.archived_demo}<div class="meta"><a href={p.archived_demo} rel="noopener nofollow" target="_blank">archive</a></div>{/if}
										</td>
										<td class="num">{p.true_hours ?? ''}</td>
										<td title={p.country_code ?? ''}>{flag(p.country_code)} {p.country_code ?? ''}</td>
										<td class="date">{unixDay(p.approved_at)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</section>
		{:else}
			<p class="empty">Nothing here.</p>
		{/each}
		{#if data.fines.pages > 1}<Pager page={data.fines.page} pages={data.fines.pages} href={(p) => finesHref(p, onlyMatched)} />{/if}
	{/if}
{/if}

{#if data.tab !== 'transactions' && data.tab !== 'deleted' && !tabs.find((t) => t.current)?.count && data.tab !== 'activity' && data.tab !== 'charts'}
	<p class="empty">Nothing here.</p>
{/if}

<style>
	.fines-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem 1.5rem;
		margin-bottom: 1rem;
	}
	.fines-head p {
		max-width: 70ch;
		margin: 0;
	}
	.fines-head a {
		color: var(--accent-ink);
	}
	.toggle {
		font-size: var(--fs-sm);
		white-space: nowrap;
	}
	.fine {
		margin: 0 0 1rem;
		border: 1px solid var(--border);
		border-radius: 8px;
		overflow: hidden;
	}
	.fine header {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 1rem;
	}
	.fine:has(table) header {
		border-bottom: 1px solid var(--border);
	}
	.dot {
		flex-shrink: 0;
		width: 0.85rem;
		height: 0.85rem;
		border-radius: 3px;
		background: #e5484d;
	}
	.back .dot {
		background: #30a46c;
	}
	.who {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	.who .muted {
		font-size: var(--fs-sm);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.amt {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		text-align: right;
	}
	.amt .num {
		font-size: 1.15rem;
		font-weight: 700;
	}
	.amt .muted {
		font-size: var(--fs-sm);
		white-space: nowrap;
	}
	.amt a {
		color: var(--accent-ink);
	}
	.deleted {
		font-size: var(--fs-sm);
	}
	.deleted tr:last-child td {
		border-bottom: 0;
	}
	.deleted th:first-child,
	.deleted td:first-child {
		padding-left: 1rem;
	}
	.deleted .desc {
		min-width: 14rem;
		max-width: 26rem;
	}
	.deleted .desc .text {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.deleted .link {
		max-width: 14rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.deleted .meta {
		margin-top: 0.15rem;
	}
	@media (max-width: 600px) {
		.fine header {
			flex-wrap: wrap;
		}
		.amt {
			align-items: flex-start;
			text-align: left;
			flex-basis: 100%;
			padding-left: 1.6rem;
		}
	}
	.money {
		margin: 0 0 1.75rem;
	}
	.gap {
		margin: 0.5rem 0 0;
		font-size: var(--fs-sm);
	}
	.expand {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}
	.expand :global(svg) {
		flex-shrink: 0;
		transition: transform 0.15s;
	}
	.expand[aria-expanded='true'] :global(svg) {
		transform: rotate(90deg);
	}
	.items ul {
		max-width: 34rem;
		margin: 0;
		padding: 0 0 0 1.25rem;
		list-style: none;
		font-size: var(--fs-sm);
	}
	.items li {
		display: grid;
		grid-template-columns: 7.5rem 8rem 6.5rem 1fr;
		gap: 0.75rem;
		padding: 0.15rem 0;
	}
	.items .all {
		display: inline-block;
		margin: 0.4rem 0 0 1.25rem;
		font-size: var(--fs-sm);
	}
	/* Plain words like "Transaction", so they need to look like links. */
	.items a {
		color: var(--accent-ink);
	}
	.items .more-items {
		margin: 0.4rem 0 0 1.25rem;
		font-size: var(--fs-sm);
	}
	.avatar {
		flex-shrink: 0;
		border-radius: 50%;
		object-fit: cover;
	}
	/* Not a person, so it sits apart at the top and isn't bold. */
	tr.anon td {
		border-bottom: 1px solid var(--border-strong);
	}
	/* The numbers line up with the name and its note together. */
	.donors > tbody > tr:not(.items) > td {
		vertical-align: middle;
	}
	tr.anon .expand {
		font-weight: 400;
		color: var(--muted);
	}
	/* Under the name, inside the same button so it opens the donor too. */
	.expand {
		flex-wrap: wrap;
	}
	.monthly {
		flex-basis: 100%;
		margin: 0.1rem 0 0 1.2rem;
		font-size: var(--fs-sm);
		font-weight: 400;
		color: var(--muted);
	}
	@media (max-width: 600px) {
		.items ul {
			padding-left: 0.5rem;
		}
		.items li {
			grid-template-columns: 6.5rem 5.5rem 4.5rem 1fr;
			gap: 0.5rem;
		}
		.items .all {
			margin-left: 0.5rem;
		}
	}
	.description {
		max-width: 70ch;
		margin: 0.6rem 0 0;
	}
	.message {
		max-width: 70ch;
		margin-top: 0.6rem;
		overflow-wrap: anywhere;
	}
	.message :global(:is(p, ul, ol)) {
		margin: 0.5rem 0 0;
	}
	.message :global(:first-child) {
		margin-top: 0;
	}
	.message :global(:is(ul, ol)) {
		padding-left: 1.25rem;
	}
	.message :global(li a) {
		text-decoration: underline;
	}
	.show-all {
		margin-top: 0.35rem;
		padding: 0;
		border: 0;
		background: none;
		color: var(--accent-ink);
		font: inherit;
		font-size: var(--fs-sm);
		text-decoration: underline;
		cursor: pointer;
	}
	.notice {
		margin: 0.75rem 0 0;
	}
	.names {
		columns: 16rem;
		column-gap: 2rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.names li {
		padding: 0.3rem 0;
		break-inside: avoid;
		border-bottom: 1px solid var(--border);
	}
	.names li:has(.badge),
	.names li:has(.tags) {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.names .tags {
		flex-shrink: 0;
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	.names a {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
	}
	.names img {
		flex-shrink: 0;
		border-radius: 50%;
		object-fit: cover;
	}
	.names .logo {
		border-radius: 5px;
	}
	.names span.logo {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		box-sizing: border-box;
		width: 24px;
		height: 24px;
		border: 1px solid var(--border-strong);
		color: var(--muted);
		font-size: var(--fs-xs);
		font-weight: 600;
	}
</style>

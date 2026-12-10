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
	import YearPicker from '#lib/components/YearPicker.svelte';
	import FlowChart from '#lib/components/FlowChart.svelte';
	import SpendTreemap from '#lib/components/SpendTreemap.svelte';
	import MonthChart from '#lib/components/MonthChart.svelte';
	import RecordTable from '#lib/components/RecordTable.svelte';
	import GrantTable from '#lib/components/GrantTable.svelte';
	import PaymentTable from '#lib/components/PaymentTable.svelte';
	import ActivityList from '#lib/components/ActivityList.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import FinesList from '#lib/components/FinesList.svelte';
	import { categoryLabel, count, date, hcbOrgUrl, money } from '#lib/format.ts';
	import { addFilter, filterToken } from '#lib/search/query.ts';
	import { periodFilter } from '#lib/months.ts';
	import { img } from '#lib/image.ts';
	import { markdownBlocks, markdownText } from '#lib/markdown.ts';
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
	// Fines by status, for the summary above the list.
	const fineSums = $derived.by(() => {
		const s = { fined: 0, back: 0, open: 0, openCents: 0, resolved: 0 };
		for (const f of data.fines) {
			s.fined += f.amount_cents;
			s.back += f.back_cents;
			if (f.state === 'resolved') s.resolved++;
			else {
				s.open++;
				s.openCents += f.amount_cents - f.back_cents;
			}
		}
		return s;
	});
	let fineFilter = $state<'all' | 'open' | 'resolved'>('all');
	const shownFines = $derived(
		fineFilter === 'all' ? data.fines : data.fines.filter((f) => (fineFilter === 'resolved') === (f.state === 'resolved'))
	);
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
			{ key: 'fines', label: 'Fines', count: data.fineTotal, show: data.fineTotal > 0 }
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
		<div class="per-day">
			<h2>Transactions per day</h2>
			<YearPicker years={data.days.years} year={data.days.year} href={(y) => `/org/${org.slug}?tab=charts${y ? `&year=${y}` : ''}`} />
		</div>
		<ActivityCalendar days={data.days.days} start={data.days.start} end={data.days.end} href={(d) => `/org/${org.slug}?q=${encodeURIComponent(`on:${d}`)}`} />
		<h2>Money in and out per day</h2>
		<ActivityCalendar money days={data.days.days} start={data.days.start} end={data.days.end} href={(d) => `/org/${org.slug}?q=${encodeURIComponent(`on:${d}`)}`} />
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
{:else if data.tab === 'fines'}
	<p class="muted fines-about">
		{#if data.isFinesOrg}
			When a spot check finds hours that shouldn't have been approved, the program that approved them pays a fine here: $12 per
			removed hour. It earns $8.50 of each $12 back by re-processing the project, and HQ sends back fines it got wrong. A fine is
			resolved once that money is back.
		{:else}
			Fines {org.name} paid for approved hours a spot check removed, $12 an hour. Re-processing a project earns $8.50 of each
			$12 back; a fine is resolved once that money is back.
		{/if}
		<a href="https://news.hackclub.com" rel="noopener" target="_blank">How fines work<ExternalLink class="after" size={13} /></a>
	</p>
	<dl class="fine-sums">
		<div><dt>Fined</dt><dd>{money(fineSums.fined)}</dd></div>
		<div><dt>Sent back</dt><dd>{money(fineSums.back)}</dd></div>
		<div><dt>Kept</dt><dd>{money(fineSums.fined - fineSums.back)}</dd></div>
		<div><dt>Still open</dt><dd>{count(fineSums.open)} <span class="muted">· {money(fineSums.openCents)}</span></dd></div>
		<div><dt>Resolved</dt><dd>{count(fineSums.resolved)}</dd></div>
	</dl>
	{#if data.isFinesOrg && data.programs.length}
		<h2>By program</h2>
		<div class="scroll programs">
			<table>
				<thead>
					<tr>
						<th>Program</th>
						<th class="num">Fines</th>
						<th class="num">Open</th>
						<th class="num">Fined</th>
						<th class="num">Back</th>
						<th class="num">Kept</th>
						<th>Last fine</th>
					</tr>
				</thead>
				<tbody>
					{#each data.programs as p (p.org_id ?? p.org_name)}
						<tr>
							<td>{#if p.org_slug}<a href="/org/{p.org_slug}?tab=fines">{p.org_name}</a>{:else}{p.org_name}{/if}</td>
							<td class="num">{count(p.count)}</td>
							<td class="num">{p.open ? count(p.open) : ''}</td>
							<td class="num">{money(p.fined_cents)}</td>
							<td class="num">{p.back_cents ? money(p.back_cents) : ''}</td>
							<td class="num">{money(p.fined_cents - p.back_cents)}</td>
							<td class="date">{date(p.last)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<h2>Every fine</h2>
	{/if}
	<div class="fine-filter" role="group" aria-label="Show fines">
		{#each [['all', 'All'], ['open', 'Open'], ['resolved', 'Resolved']] as [k, label] (k)}
			<button type="button" aria-pressed={fineFilter === k} onclick={() => (fineFilter = k as typeof fineFilter)}>{label}</button>
		{/each}
	</div>
	<FinesList fines={shownFines} showOrg={data.isFinesOrg} />
{/if}

{#if data.tab !== 'transactions' && !tabs.find((t) => t.current)?.count && data.tab !== 'activity' && data.tab !== 'charts'}
	<p class="empty">Nothing here.</p>
{/if}

<style>
	.fines-about {
		max-width: 75ch;
		margin: 0 0 1rem;
	}
	.fines-about a {
		color: var(--accent-ink);
	}
	.fine-sums {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 2rem;
		margin: 0 0 1.5rem;
	}
	.fine-sums dt {
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.fine-sums dd {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.programs {
		max-height: 28rem;
		overflow-y: auto;
		margin-bottom: 1.5rem;
	}
	.fine-filter {
		display: inline-flex;
		margin: 0 0 0.75rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		overflow: hidden;
	}
	.fine-filter button {
		padding: 0.25rem 0.75rem;
		border: 0;
		background: none;
		color: var(--muted);
		font: inherit;
		font-size: var(--fs-sm);
		cursor: pointer;
	}
	.fine-filter button + button {
		border-left: 1px solid var(--border-strong);
	}
	.fine-filter button[aria-pressed='true'] {
		background: var(--accent);
		color: var(--on-accent);
	}
	/* The year picker sits on the heading's line and drops under it when there's no room. */
	.per-day {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		column-gap: 1.5rem;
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

<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import MerchantIcon from '#lib/components/MerchantIcon.svelte';
	import ActivityCalendar from '#lib/components/ActivityCalendar.svelte';
	import MonthChart from '#lib/components/MonthChart.svelte';
	import SearchView from '#lib/components/SearchView.svelte';
	import UserLink from '#lib/components/UserLink.svelte';
	import { count, date, merchantHref, money } from '#lib/format.ts';
	import { filterToken } from '#lib/search/query.ts';
	import { periodFilter } from '#lib/months.ts';
	import { img } from '#lib/image.ts';
	import FeedLink from '#lib/components/FeedLink.svelte';
	let { data } = $props();
	const s = $derived(data.summary);
	const base = $derived(merchantHref(s.name));
	// The exact-name view keeps ?exact on its links.
	const names = $derived(data.spellings[0]?.total ?? 1);
	const keep = $derived<Record<string, string>>(data.exact ? { exact: '' } : {});
	const withQ = (q: string) => `${merchantHref(s.name, data.exact)}${data.exact ? '&' : '?'}q=${encodeURIComponent(q)}`;
	const figures = $derived([
		{ label: 'Spent', value: money(s.spent) },
		{ label: 'Transactions', value: count(s.swipes) },
		{ label: 'Organizations', value: count(s.orgs) }
	]);
	const feedHref = $derived(`${merchantHref(s.name)}/feed.atom${data.exact ? '?exact' : ''}`);
	const orgHref = (slug: string) => `/org/${slug}?q=${encodeURIComponent(filterToken(data.exact ? 'memo' : 'merchant', s.name))}`;
</script>

<Meta title={s.name} description="Card transactions at {s.name} by organizations on HCB." image="/og/merchant/{encodeURIComponent(s.name)}" index={!data.exact} />

<svelte:head><link rel="alternate" type="application/atom+xml" title="Card transactions at {s.name}" href={feedHref} /></svelte:head>

<PageHeader title={s.name} crumbs={[{ href: '/merchants', label: 'Merchants' }]} {figures}>
	{#snippet lead()}<MerchantIcon name={s.name} size={36} />{/snippet}
	{#snippet facts()}
		{#if data.exact}
			Card transactions named exactly this{#if s.first}, since {date(s.first)}{/if}. <a href={merchantHref(s.name)}>All spellings</a>
		{:else}
			Card transactions {names > 1 ? `under ${count(names)} names` : 'with this name'}{#if s.first}, since {date(s.first)}{/if}
		{/if}
		· <FeedLink href={feedHref} title="Follow new card transactions here in a feed reader or with Slack's /feed" />
	{/snippet}
</PageHeader>

<h2>Spent per month</h2>
<MonthChart months={data.months} unit={data.unit} outLabel="Spent" href={(m) => `${withQ(periodFilter(m, data.unit))}#swipes`} />

{#if data.days.days.length}
	<h2>Transactions per day</h2>
	<ActivityCalendar days={data.days.days} end={data.days.end} href={(d) => `${withQ(`on:${d}`)}#swipes`} />
{/if}

<div class="cols">
	<section>
		<h2>Organizations</h2>
		<div class="scroll">
			<table>
				<thead><tr><th>Organization</th><th class="num">Transactions</th><th class="num">Spent</th></tr></thead>
				<tbody>
					{#each data.orgs as o (o.slug)}
						<tr>
							<td><a class="org" href={orgHref(o.slug)}>{#if o.logo}<img src={img(o.logo)} alt="" width="18" height="18" loading="lazy" />{/if}{o.name}</a></td>
							<td class="num muted">{count(o.swipes)}</td>
							<td class="num">{money(o.spent)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if s.orgs > data.orgs.length}<p class="muted more">The {data.orgs.length} that spent the most, of {count(s.orgs)}.</p>{/if}
	</section>
	<section>
		<h2>Biggest transactions</h2>
		<div class="scroll">
			<table>
				<thead><tr><th class="date">Date</th><th>Organization</th><th class="num">Amount</th></tr></thead>
				<tbody>
					{#each data.biggest as b (b.id)}
						<tr>
							<td class="date"><a href="/txn/{b.id}">{date(b.date)}</a></td>
							<td>
								<a href="/org/{b.org_slug}">{b.org_name}</a>
								{#if b.user_name}<div class="meta"><UserLink id={b.user_id} name={b.user_name} /></div>{/if}
							</td>
							<td class="num">{money(Math.abs(b.amount_cents))}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
</div>

{#if data.spellings.length > 1}
	<h2>Names on the transactions</h2>
	<div class="scroll spellings">
		<table>
			<thead><tr><th>Name</th><th class="num">Transactions</th></tr></thead>
			<tbody>
				{#each data.spellings as sp (sp.name)}
					<tr>
						<td><a href={merchantHref(sp.name, true)}>{sp.name}</a></td>
						<td class="num muted">{count(sp.swipes)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if names > data.spellings.length}<p class="muted more">The {data.spellings.length} used most, of {count(names)}.</p>{/if}
{/if}

<h2 id="swipes">Transactions</h2>
<SearchView result={data.result} {base} {keep} placeholder="Search {s.name} transactions" />

<style>
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
		margin-top: 1rem;
		gap: 0 3rem;
		align-items: start;
	}
	.org {
		display: inline-flex;
		vertical-align: top;
		align-items: center;
		gap: 0.4rem;
	}
	.org img {
		flex-shrink: 0;
		margin-block: -0.2rem;
		border-radius: 4px;
		object-fit: cover;
	}
	.spellings {
		max-width: 32rem;
	}
	.more {
		margin: 0.6rem 0 0;
		font-size: var(--fs-sm);
	}
</style>

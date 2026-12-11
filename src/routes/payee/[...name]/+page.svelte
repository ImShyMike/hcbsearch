<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ActivityCalendar from '#lib/components/ActivityCalendar.svelte';
	import MonthChart from '#lib/components/MonthChart.svelte';
	import SearchView from '#lib/components/SearchView.svelte';
	import { count, date, money, payeeHref, typeLabel } from '#lib/format.ts';
	import { periodFilter } from '#lib/months.ts';
	import { img } from '#lib/image.ts';
	let { data } = $props();
	const s = $derived(data.summary);
	const base = $derived(payeeHref(s.name));
	const withQ = (q: string) => `${base}?q=${encodeURIComponent(q)}`;
	const figures = $derived([
		{ label: 'Paid', value: money(s.paid) },
		{ label: 'Payments', value: count(s.payments) },
		{ label: 'Organizations', value: count(s.orgs) }
	]);
	const kinds = $derived(data.kinds.map((k) => `${count(k.n)} ${typeLabel(k.type)}${k.n === 1 ? '' : 's'}`).join(', '));
</script>

<Meta title={s.name} description="Payments to {s.name} from organizations on HCB." image="/og/payee/{encodeURIComponent(s.name)}" index={false} />

<PageHeader title={s.name} {figures}>
	{#snippet facts()}
		{kinds}{#if s.first}, since {date(s.first)}{/if}
	{/snippet}
</PageHeader>

<h2>Paid per month</h2>
<MonthChart months={data.months} unit={data.unit} outLabel="Paid" href={(m) => `${withQ(periodFilter(m, data.unit))}#payments`} />

{#if data.days.days.length}
	<h2>Payments per day</h2>
	<ActivityCalendar days={data.days.days} end={data.days.end} href={(d) => `${withQ(`on:${d}`)}#payments`} />
{/if}

<div class="cols">
	<section>
		<h2>Organizations</h2>
		<div class="scroll">
			<table>
				<thead><tr><th>Organization</th><th class="num">Payments</th><th class="num">Paid</th></tr></thead>
				<tbody>
					{#each data.orgs as o (o.slug)}
						<tr>
							<td><a class="org" href="/org/{o.slug}">{#if o.logo}<img src={img(o.logo)} alt="" width="18" height="18" loading="lazy" />{/if}{o.name}</a></td>
							<td class="num muted">{count(o.payments)}</td>
							<td class="num">{money(o.paid)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if s.orgs > data.orgs.length}<p class="muted more">The {data.orgs.length} that paid the most, of {count(s.orgs)}.</p>{/if}
	</section>
	<section>
		<h2>Biggest payments</h2>
		<div class="scroll">
			<table>
				<thead><tr><th class="date">Date</th><th>Organization</th><th class="num">Amount</th></tr></thead>
				<tbody>
					{#each data.biggest as b (b.id)}
						<tr>
							<td class="date"><a href="/txn/{b.id}">{date(b.date)}</a></td>
							<td>
								<a href="/org/{b.org_slug}">{b.org_name}</a>
								<!-- Most memos only say "Check to <payee>", which the page already says. -->
								{#if b.memo && !b.memo.toLowerCase().endsWith(s.name.toLowerCase())}<div class="meta">{b.memo}</div>{/if}
							</td>
							<td class="num">{money(Math.abs(b.amount_cents))}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
</div>

<h2 id="payments">Payments</h2>
<SearchView result={data.result} {base} placeholder="Search payments to {s.name}" />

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
	.more {
		margin: 0.6rem 0 0;
		font-size: var(--fs-sm);
	}
</style>

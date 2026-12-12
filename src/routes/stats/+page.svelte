<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import { typeIcon } from '#lib/icons.ts';
	import { categoryLabel, count, date, money } from '#lib/format.ts';
	import { filterToken, flowQuery } from '#lib/search/query.ts';
	import Ago from '#lib/components/Ago.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ActivityCalendar from '#lib/components/ActivityCalendar.svelte';
	import YearPicker from '#lib/components/YearPicker.svelte';
	import FlowChart from '#lib/components/FlowChart.svelte';
	import WorldMap from '#lib/components/WorldMap.svelte';
	import TimeChart from '#lib/components/TimeChart.svelte';
	import Tabs from '#lib/components/Tabs.svelte';
	let { data } = $props();

	const TABS = [
		['money', 'Money'],
		['growth', 'Growth'],
		['daily', 'Daily'],
		['orgs', 'Organizations'],
		['grants', 'Card grants']
	] as const;
	const tabs = $derived(
		TABS.map(([key, label]) => ({ href: key === 'money' ? '/stats' : `/stats?tab=${key}`, label, current: data.tab === key }))
	);

	const LABELS: Record<string, string> = {
		donation: 'Donations',
		invoice: 'Invoices',
		card_charge: 'Card transactions',
		reimbursed_expense: 'Reimbursements',
		ach_transfer: 'ACH transfers',
		card_grant: 'Card grants',
		check: 'Checks',
		wire_transfer: 'Wires',
		wise_transfer: 'Wise transfers',
		paypal_transfer: 'PayPal transfers',
		hcb_fee: 'HCB fees'
	};

	// Whole dollars: cents are noise at this size.
	const dollars = (cents: number) => money(Math.round(cents / 100) * 100).replace(/\.00$/, '');
	const monthName = (m: string | undefined) =>
		m ? new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`)) : '';
	const total = (rows: { n: number; part?: number; cents?: number }[], key: 'n' | 'part' | 'cents' = 'n') => rows.reduce((n, r) => n + (r[key] ?? 0), 0);
	const yearMax = $derived(Math.max(1, ...(data.money?.years ?? []).flatMap((y) => [y.moneyIn, y.moneyOut])));
	const sum = (key: 'n' | 'given' | 'back' | 'balance', status?: string) =>
		(data.grants ?? []).filter((g) => !status || g.status === status).reduce((n, g) => n + g[key], 0);
	const given = $derived(sum('given'));
	const grantCount = $derived(sum('n'));
	const grantParts: { label: string; cents: number; href?: string }[] = $derived.by(() => {
		const active = sum('balance', 'Active');
		const invited = sum('balance', 'Invited');
		const back = sum('back');
		const left = sum('balance');
		return [
			{ label: 'Spent', cents: given - back - left },
			{ label: 'Came back to the organization', cents: back },
			{ label: 'Still on active grants', cents: active, href: grantsHref('active') },
			{ label: 'On invites nobody has accepted yet', cents: invited, href: grantsHref('invited') },
			{ label: 'On frozen cards', cents: left - active - invited, href: grantsHref('frozen') }
		];
	});
	const figures = $derived([
		{ label: 'Held by public organizations', value: dollars(data.totals.balance), href: '/?mode=orgs' },
		{ label: 'Organizations', value: count(data.totals.orgs), href: '/?mode=orgs' },
		{
			label: data.totals.first ? `Transactions since ${date(data.totals.first)}` : 'Transactions',
			value: count(data.totals.txns),
			href: '/?mode=transactions'
		}
	]);

	// The sums here skip swipes only seen in the activity feed, so the search they link to does too.
	const search = (q: string) => `/?q=${encodeURIComponent(`${q} -is:feed`)}`;
	const orgsWhere = (key: 'category' | 'country', value: string | null) =>
		`/?mode=orgs&q=${encodeURIComponent(`${key}:${value === null ? 'none' : /\s/.test(value) ? `"${value}"` : value}`)}`;
	// Grant search matches a status by its first word, which is also what HCB's statuses start with.
	function grantsHref(status: string | null) {
		return `/?mode=grants&q=${encodeURIComponent((status ?? '').split(' ')[0].toLowerCase())}`;
	}
</script>

<Meta title="Stats" description="Totals across organizations on HCB." image="/og/page/stats" />

<PageHeader title="Stats" {figures}>
	{#snippet facts()}Updated <Ago at={data.at} serverNow={data.at} />{/snippet}
</PageHeader>

<Tabs {tabs} label="Stats" />

{#if data.money}

	<h2>Where the money comes from and goes</h2>
	<FlowChart
		inflows={data.money.flows.in}
		outflows={data.money.flows.out}
		center="Public organizations"
		source="site"
		held
		href={(type, side) => search(flowQuery(type, side))}
	/>
	<p class="muted small note">
		Leaves out transfers between public organizations and moves between HCB's own bank accounts. What comes in minus what goes
		out is about what organizations hold now.
	</p>

	<div class="cols">
		<section>
			<h2>Donations and invoices</h2>
			<table>
				<thead><tr><th>Type</th><th class="num">Transactions</th><th class="num">Total</th></tr></thead>
				<tbody>
					{#each data.money.incoming as t (t.type)}
						{@const I = typeIcon(t.type)}
						<tr>
							<td><a class="type" href={search(filterToken('type', t.type))}><I />{LABELS[t.type] ?? t.type}</a></td>
							<td class="num muted">{count(t.n)}</td>
							<td class="num">{dollars(t.total)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			<p class="muted small note">
				Bank deposits and transfers between organizations aren't counted, since many of them just move money between accounts.
				Most money arrives that way, so these don't add up to the balance.
			</p>
		</section>
		<section>
			<h2>Spending</h2>
			<table>
				<thead><tr><th>Type</th><th class="num">Transactions</th><th class="num">Total</th></tr></thead>
				<tbody>
					{#each data.money.outgoing as t (t.type)}
						{@const I = typeIcon(t.type)}
						<tr>
							<td><a class="type" href={search(filterToken('type', t.type))}><I />{LABELS[t.type] ?? t.type}</a></td>
							<td class="num muted">{count(t.n)}</td>
							<td class="num">{dollars(t.total)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	</div>

	<h2>By year</h2>
	<div class="scroll">
		<table class="years">
			<thead>
				<tr>
					<th>Year</th>
					<th class="num">Transactions</th>
					<th class="num"><span class="key in"></span>Money in</th>
					<th class="num"><span class="key out"></span>Money out</th>
					<th class="num">Donations and invoices</th>
					<th class="num">Spending</th>
					<th class="bars"><span class="visually-hidden">Chart</span></th>
				</tr>
			</thead>
			<tbody>
				{#each data.money.years as y (y.year)}
					<tr>
						<td class="year"><a href={search(`on:${y.year}`)}>{y.year}</a></td>
						<td class="num muted">{count(y.n)}</td>
						<td class="num">{dollars(y.moneyIn)}</td>
						<td class="num">{dollars(y.moneyOut)}</td>
						<td class="num">{dollars(y.inflow)}</td>
						<td class="num">{dollars(y.outflow)}</td>
						<td class="bars" aria-hidden="true">
							<div class="bar in" style="width: {(y.moneyIn / yearMax) * 100}%"></div>
							<div class="bar out" style="width: {(y.moneyOut / yearMax) * 100}%"></div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>

{/if}

{#if data.growth}
	{@const g = data.growth}
	{@const since = (rows: { d: string }[]) => monthName(rows[0]?.d.slice(0, 7))}
	<h2>New organizations</h2>
	<p class="muted small">{count(total(g.orgs))} organizations since {since(g.orgs)}.</p>
	<TimeChart id="orgs" hint rows={g.orgs} label="New organizations" total="organizations by then" />

	<h2>People spending money</h2>
	<p class="muted small">
		{count(total(g.people.year, 'part'))} people have spent money through HCB since {since(g.people.day)}, on a card, a card grant, a
		reimbursement or a transfer.
	</p>
	<TimeChart id="people" units={g.people} label="People" partLabel="First time" restLabel="Spent before" total="people by then" />

	<h2>Card grants</h2>
	<p class="muted small">{count(total(g.grants))} card grants since {since(g.grants)}, worth {dollars(total(g.grants, 'cents'))}.</p>
	<TimeChart
		id="grants"
		rows={g.grants}
		label="Card grants"
		total="card grants by then"
		amountLabel="Dollars given"
		amountTotal="given by then"
	/>
{/if}

{#if data.days}
	<YearPicker years={data.days.years} year={data.days.year} href={(y) => (y ? `/stats?tab=daily&year=${y}` : '/stats?tab=daily')} />
	<h2>Transactions per day</h2>
	<ActivityCalendar days={data.days.days} start={data.days.start} end={data.days.end} href={(d) => search(`on:${d}`)} />

	<h2>Money in and out per day</h2>
	<ActivityCalendar money days={data.days.days} start={data.days.start} end={data.days.end} href={(d) => search(`on:${d}`)} />

{/if}

{#if data.orgs}
	<h2>Where organizations are</h2>
	<WorldMap rows={data.orgs.map} href={(r) => orgsWhere('country', r.name)} />

	<div class="cols">
		<section>
			<h2>Biggest balances</h2>
			<table>
				<thead><tr><th>Organization</th><th class="num">Balance</th></tr></thead>
				<tbody>
					{#each data.orgs.top as o (o.slug)}
						<tr><td><a href="/org/{o.slug}">{o.name}</a></td><td class="num">{dollars(o.balance)}</td></tr>
					{/each}
				</tbody>
			</table>
			<p class="more"><a href="/rankings?by=balance">Rankings</a> by balance, money raised, spending and more</p>
		</section>
		<section>
			<h2>By category</h2>
			<table>
				<thead><tr><th>Category</th><th class="num">Organizations</th><th class="num">Balance</th></tr></thead>
				<tbody>
					{#each data.orgs.categories as c (c.category)}
						<tr>
							<td><a href={orgsWhere('category', c.category)}>{c.category ? categoryLabel(c.category) : 'None'}</a></td>
							<td class="num muted">{count(c.n)}</td>
							<td class="num">{dollars(c.balance)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
		{#if data.orgs.countries.length}
			<section>
				<h2>Countries</h2>
				<table>
					<thead><tr><th>Country</th><th class="num">Organizations</th></tr></thead>
					<tbody>
						{#each data.orgs.countries as c (c.country)}
							<tr><td><a href={orgsWhere('country', c.country)}>{c.country}</a></td><td class="num">{count(c.n)}</td></tr>
						{/each}
					</tbody>
				</table>
				<p class="muted small note">From HCB's directory. Not every organization is listed there.</p>
			</section>
		{/if}
	</div>

{/if}

{#if data.grants}
	<p><a href="/?mode=grants">{count(grantCount)} grants</a>, {dollars(given)} given.</p>
	<div class="cols">
		<section>
			<table>
				<thead><tr><th>Where the money is</th><th class="num">Amount</th></tr></thead>
				<tbody>
					{#each grantParts as part (part.label)}
						<tr>
							<td>{#if part.href}<a href={part.href}>{part.label}</a>{:else}{part.label}{/if}</td>
							<td class="num">{dollars(part.cents)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			<p class="muted small note">Money comes back when a grant is canceled or expires, or when the organization takes some back early.</p>
		</section>
		<section>
			<table>
				<thead><tr><th>Status</th><th class="num">Grants</th><th class="num">Given</th></tr></thead>
				<tbody>
					{#each data.grants as g (g.status)}
						<tr>
							<td><a href={grantsHref(g.status)}>{g.status === 'Returned' ? 'Returned (canceled)' : (g.status ?? 'Unknown')}</a></td>
							<td class="num muted">{count(g.n)}</td>
							<td class="num">{dollars(g.given)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	</div>
{/if}

<style>
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 0 3rem;
		align-items: start;
	}
	.small {
		font-size: var(--fs-sm);
	}
	.note {
		margin: 0.6rem 0 0;
	}
	.more {
		margin: 0.6rem 0 0;
		font-size: var(--fs-sm);
	}
	/* Number columns hug their contents so the chart gets the rest of the row. */
	.years th,
	.years td {
		width: 1%;
	}
	.years .num {
		padding-left: 2rem;
	}
	.year {
		font-weight: 600;
	}
	/* Keeps a wrapping label beside its icon instead of dropping under it. */
	.type {
		display: inline-flex;
		align-items: center;
	}
	.years .bars {
		width: auto;
		min-width: 10rem;
		padding-left: 2rem;
		vertical-align: middle;
	}
	.bar {
		height: 5px;
		margin: 2px 0;
		border-radius: 2px;
	}
	.key {
		display: inline-block;
		width: 0.6rem;
		height: 0.6rem;
		margin-right: 0.35rem;
		border-radius: 2px;
	}
	.in {
		background: var(--accent-ink);
	}
	.out {
		background: var(--chart-out);
	}
	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	@media (max-width: 720px) {
		.years .bars,
		.key {
			display: none;
		}
		.years th,
		.years td {
			width: auto;
		}
		.years .num {
			padding-left: 0.6rem;
		}
		.years th {
			white-space: normal;
		}
	}
</style>

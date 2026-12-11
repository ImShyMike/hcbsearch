<script lang="ts">
	// Card grant money: which orgs gave it, what happened to it, and where the spent part went.
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import Sankey, { type SankeyLink, type SankeyNode } from '#lib/components/Sankey.svelte';
	import { count, merchantHref, money } from '#lib/format.ts';
	import type { GrantOrg } from '#lib/server/charts.ts';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { keepInUrl } from '#lib/url-state.ts';

	let { data } = $props();

	/** The org picked to see only its money, by slug. */
	let only = $state<string | null>(untrack(() => data.orgs.find((o) => o.slug && o.slug === page.url.searchParams.get('only'))?.slug ?? null));
	/** The chart over the whole screen. */
	let big = $state(page.url.searchParams.has('big'));
	$effect(() => {
		const state = { only, big };
		untrack(() => keepInUrl(state));
	});
	let areaW = $state(0);
	let areaH = $state(0);
	$effect(() => {
		document.documentElement.style.overflow = big ? 'hidden' : '';
		return () => {
			document.documentElement.style.overflow = '';
		};
	});
	// The server sends the most orgs and shops the expanded chart shows; the normal one folds the rest away.
	const nOrgs = $derived(big ? 30 : 14);
	const nShops = $derived(big ? 30 : 16);
	const foldAt = (at: number[], n: number) => [...at.slice(0, n), at.slice(n).reduce((a, b) => a + b, 0)];
	function fold(orgs: GrantOrg[], n: number, shops: number): GrantOrg[] {
		const keep = orgs.slice(0, n).map((o) => ({ ...o, at: foldAt(o.at, shops) }));
		const tail = orgs.slice(n);
		if (!tail.length) return keep;
		const add = (f: (o: GrantOrg) => number) => tail.reduce((s, o) => s + f(o), 0);
		const at = tail.reduce((acc, o) => acc.map((v, i) => v + o.at[i]), Array(data.merchants.length + 1).fill(0));
		return [
			...keep,
			{
				slug: null,
				name: 'All other orgs',
				grants: add((o) => o.grants),
				given: add((o) => o.given),
				back: add((o) => o.back),
				left: add((o) => o.left),
				spent: add((o) => o.spent),
				at: foldAt(at, shops)
			}
		];
	}
	const onlyOrg = $derived(only ? (data.orgs.find((o) => o.slug === only) ?? null) : null);
	const shown = $derived(onlyOrg ? [{ ...onlyOrg, at: foldAt(onlyOrg.at, nShops) }] : fold(data.orgs, nOrgs, nShops));
	const merchants = $derived(data.merchants.slice(0, nShops));
	// The tables below match the normal chart.
	const tableOrgs = fold(untrack(() => data.orgs), 14, 16);
	const tableShops = untrack(() => data.merchants.slice(0, 16));
	const pct = (v: number, of: number) => (of > 0 ? `${Math.round((v / of) * 100)}%` : '');

	const chart = $derived.by(() => {
		const orgs = shown;
		const total = orgs.reduce((n, o) => n + o.given, 0);
		const sum = (f: (o: GrantOrg) => number) => orgs.reduce((n, o) => n + f(o), 0);
		const outcomes = (
			[
				{ id: 'spent', label: 'Spent', value: sum((o) => o.spent), tone: 'accent', strong: true },
				{ id: 'back', label: 'Came back', value: sum((o) => o.back), tone: 'green', strong: true },
				{ id: 'left', label: 'Still on cards', value: sum((o) => o.left), tone: 'gray', strong: true }
			] satisfies SankeyNode[]
		).filter((o) => o.value > 0) as SankeyNode[];
		for (const o of outcomes) o.tip = `${o.label}: ${money(o.value)} (${pct(o.value, total)})`;
		const shops: SankeyNode[] = [
			...merchants
				.map((m, i) => ({ id: `m${i}`, label: m.name, value: sum((o) => o.at[i]), href: merchantHref(m.name) }))
				.sort((a, b) => b.value - a.value),
			{ id: 'elsewhere', label: 'Everywhere else', value: sum((o) => o.at[merchants.length]) }
		].filter((m) => m.value > 0);
		const givers: SankeyNode[] = orgs.map((o, i) => ({
			id: `o${i}`,
			label: o.name,
			value: o.given,
			href: o.slug ? `/org/${o.slug}` : undefined,
			pick: !!o.slug,
			tip: `${o.name}: ${money(o.given)} over ${count(o.grants)} grants${o.slug ? '. Click to see only its money' : ''}`
		}));
		const links: SankeyLink[] = [];
		orgs.forEach((o, i) => {
			links.push({ from: `o${i}`, to: 'spent', value: o.spent, tone: 'accent', tip: `${o.name}: ${money(o.spent)} spent (${pct(o.spent, o.given)})` });
			links.push({ from: `o${i}`, to: 'back', value: o.back, tone: 'green', tip: `${o.name}: ${money(o.back)} came back (${pct(o.back, o.given)})` });
			links.push({ from: `o${i}`, to: 'left', value: o.left, tone: 'gray', tip: `${o.name}: ${money(o.left)} still on cards (${pct(o.left, o.given)})` });
		});
		for (const s of shops) links.push({ from: 'spent', to: s.id, value: s.value, tone: 'accent', tip: `${money(s.value)} spent at ${s.label}` });
		return { columns: [givers, outcomes, shops], links, total };
	});

	function pick(id: string) {
		const o = shown[Number(id.slice(1))];
		only = only ? null : o.slug;
	}
</script>

<Meta
	title={onlyOrg ? `Where ${onlyOrg.name}'s card grant money ends up` : 'Where card grant money ends up'}
	description="Card grant money on HCB: who gave it, what happened to it, and the shops it was spent at."
	image={onlyOrg?.slug ? `/og/org/${onlyOrg.slug}` : '/og/page/grants'}
	keep={['only']}
/>

<PageHeader
	title="Where card grant money ends up"
	figures={[
		{ label: `Given over ${count(data.orgs.reduce((n, o) => n + o.grants, 0))} card grants`, value: money(chart.total) },
		{ label: 'Spent', value: money(data.orgs.reduce((n, o) => n + o.spent, 0)) },
		{ label: 'Came back', value: money(data.orgs.reduce((n, o) => n + o.back, 0)), income: true },
		{ label: 'Still on cards', value: money(data.orgs.reduce((n, o) => n + o.left, 0)) }
	]}
>
	<p class="lede">Card grants from each org, what happened to the money, and the shops it was spent at.</p>
</PageHeader>
<svelte:window onkeydown={(e) => e.key === 'Escape' && big && (big = false)} />

<ChartTabs />
<div class="frame" class:big>
	<div class="bar">
		<div>
			{#if big}<h2>Where card grant money ends up</h2>{/if}
			<p class="muted hint">
				{#if onlyOrg}
					{onlyOrg.name} gave {money(onlyOrg.given)} over {count(onlyOrg.grants)} card grants.
					<button type="button" class="link" onclick={() => (only = null)}>Show every org</button>
				{:else}
					Click an org to see only its money.
				{/if}
			</p>
		</div>
		<button type="button" class="tool" onclick={() => (big = !big)}
			>{#if big}<Minimize2 size={14} aria-hidden="true" />Close{:else}<Maximize2 size={14} aria-hidden="true" />Expand{/if}</button
		>
	</div>
	<!-- Drawn at the space's own width (and its height when expanded), so it never stretches. -->
	<div class="area" bind:clientWidth={areaW} bind:clientHeight={areaH}>
		<Sankey
			width={Math.max(640, (areaW || 1108) - 8)}
			height={big ? Math.max(420, areaH - 8, Math.max(shown.length, merchants.length + 1) * 22) : 720}
			columns={chart.columns}
			links={chart.links}
			onpick={pick}
			label="Card grant money from orgs, to what happened to it, to the shops it was spent at"
		/>
	</div>
</div>

<p class="muted key">
	<span class="sw accent"></span>Spent <span class="sw green"></span>Came back to the org (returned, canceled or expired) <span class="sw gray"></span>Still on
	the cards. Shops come from each grant's spending list; an org's share at each shop is scaled to what its grants spent.
</p>

{#snippet orgTable()}
	<table>
		<thead><tr><th>Org</th><th class="num">Grants</th><th class="num">Given</th><th class="num">Spent</th><th class="num">Came back</th><th class="num">Still on cards</th></tr></thead>
		<tbody>
			{#each tableOrgs as o, i (i)}
				<tr>
					<td>{#if o.slug}<a href="/org/{o.slug}">{o.name}</a>{:else}{o.name}{/if}</td>
					<td class="num">{count(o.grants)}</td>
					<td class="num">{money(o.given)}</td>
					<td class="num">{money(o.spent)}</td>
					<td class="num">{money(o.back)}</td>
					<td class="num">{money(o.left)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

<div class="tables">
	<section>
		<h2>Orgs that gave the most</h2>
		{@render orgTable()}
	</section>
	<section>
		<h2>Shops it was spent at</h2>
		<table>
			<thead><tr><th>Shop</th><th class="num">Transactions</th><th class="num">Spent</th></tr></thead>
			<tbody>
				{#each tableShops as m, i (i)}
					<tr>
						<td><a href={merchantHref(m.name)}>{m.name}</a></td>
						<td class="num">{count(m.swipes)}</td>
						<td class="num">{money(m.spent)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
</div>

<style>
	.muted {
		color: var(--muted);
		font-size: 0.85rem;
	}
	.lede {
		color: var(--muted);
		margin: 0.6rem 0 0;
	}
	.hint {
		margin: 0;
	}
	.frame {
		margin-top: 1rem;
	}
	.bar {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.75rem;
	}
	.bar h2 {
		font-size: 1.1rem;
		margin: 0 0 0.2rem;
	}
	.tool {
		font: inherit;
		font-size: 0.85rem;
		padding: 0.3rem 0.8rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
		flex: none;
	}
	/* Expanded: the chart covers the screen. */
	.frame.big {
		position: fixed;
		inset: 0;
		z-index: 200;
		margin: 0;
		padding: 1rem 1.25rem;
		background: var(--bg);
		display: flex;
		flex-direction: column;
	}
	/* Scrolls when 30 rows need more room than the screen has. */
	.frame.big .area {
		flex: 1;
		min-height: 0;
		overflow-x: hidden;
		overflow-y: auto;
	}
	.link {
		all: unset;
		cursor: pointer;
		color: var(--accent-ink);
		text-decoration: underline;
	}
	.key {
		margin: 0.75rem 0;
		line-height: 1.7;
		max-width: 860px;
	}
	.sw {
		display: inline-block;
		width: 0.8em;
		height: 0.8em;
		border-radius: 2px;
		margin: 0 0.3em 0 0.6em;
		vertical-align: -0.05em;
	}
	.sw:first-child {
		margin-left: 0;
	}
	.sw.accent {
		background: var(--accent);
	}
	.sw.green {
		background: var(--green);
	}
	.sw.gray {
		background: var(--graph-node);
	}
	.tables {
		display: grid;
		grid-template-columns: 3fr 2fr;
		gap: 2rem;
		margin-top: 2rem;
	}
	.tables h2 {
		font-size: 1.2rem;
		margin: 0 0 0.6rem;
	}
	.tables table {
		width: 100%;
	}
	@media (max-width: 860px) {
		.tables {
			grid-template-columns: 1fr;
		}
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.tool {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}
</style>

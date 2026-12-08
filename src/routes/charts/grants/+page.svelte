<script lang="ts">
	// Card grant money: which orgs gave it, what happened to it, and where the spent part went.
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import Sankey, { type SankeyLink, type SankeyNode } from '#lib/components/Sankey.svelte';
	import { count, merchantHref, money } from '#lib/format.ts';
	import type { GrantOrg } from '#lib/server/charts.ts';

	let { data } = $props();

	let only = $state<GrantOrg | null>(null);
	const shown = $derived(only ? [only] : data.orgs);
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
			...data.merchants
				.map((m, i) => ({ id: `m${i}`, label: m.name, value: sum((o) => o.at[i]), href: merchantHref(m.name) }))
				.sort((a, b) => b.value - a.value),
			{ id: 'elsewhere', label: 'Everywhere else', value: sum((o) => o.at[data.merchants.length]) }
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
		only = only ? null : o;
	}
</script>

<Meta title="Where card grant money ends up" description="Card grant money on HCB: who gave it, what happened to it, and the shops it was spent at." />

<ChartTabs />
<h1>Where card grant money ends up</h1>
<p class="muted lede">
	{#if only}
		{only.name} gave {money(only.given)} over {count(only.grants)} card grants.
		<button type="button" class="link" onclick={() => (only = null)}>Show every org</button>
	{:else}
		{money(chart.total)} given out over {count(data.orgs.reduce((n, o) => n + o.grants, 0))} card grants. Click an org to see only its money.
	{/if}
</p>

<Sankey columns={chart.columns} links={chart.links} onpick={pick} label="Card grant money from orgs, to what happened to it, to the shops it was spent at" />

<p class="muted key">
	<span class="sw accent"></span>Spent <span class="sw green"></span>Came back to the org (returned, canceled or expired) <span class="sw gray"></span>Still on
	the cards. Shops come from each grant's spending list; an org's share at each shop is scaled to what its grants spent.
</p>

<details>
	<summary>As a table</summary>
	<table>
		<thead><tr><th>Org</th><th class="num">Grants</th><th class="num">Given</th><th class="num">Spent</th><th class="num">Came back</th><th class="num">Still on cards</th></tr></thead>
		<tbody>
			{#each data.orgs as o, i (i)}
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
</details>

<style>
	h1 {
		font-size: 1.25rem;
		margin: 0 0 0.3rem;
	}
	.muted {
		color: var(--muted);
		font-size: 0.85rem;
	}
	.lede {
		margin: 0 0 1rem;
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
	details {
		margin-top: 1rem;
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
</style>

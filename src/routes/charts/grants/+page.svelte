<script lang="ts">
	// Card grant money: which orgs gave it, what happened to it, and where the spent part went.
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import { count, merchantHref, money } from '#lib/format.ts';
	import { shortMoney } from '#lib/charts.ts';
	import type { GrantOrg } from '#lib/server/charts.ts';

	let { data } = $props();

	type Side = 'org' | 'outcome' | 'merchant';
	interface SNode {
		id: string;
		side: Side;
		label: string;
		value: number;
		href?: string;
		org?: GrantOrg;
		y: number;
		h: number;
		/** Where the next link leaves from and arrives at. */
		out: number;
		in: number;
	}
	interface SLink {
		from: SNode;
		to: SNode;
		value: number;
		tone: 'spent' | 'back' | 'left';
		y0: number;
		y1: number;
		h: number;
	}

	const W = 1100;
	const H = 620;
	const NODE = 12;
	// Shops get more room between them, so every one has space for its name.
	const GAP = { org: 6, outcome: 10, merchant: 14 };
	const X = { org: 230, outcome: 540, merchant: 860 };

	let only = $state<GrantOrg | null>(null);
	let hover = $state<{ text: string; x: number; y: number } | null>(null);
	let hot = $state<SNode | SLink | null>(null);

	const shown = $derived(only ? [only] : data.orgs);

	const chart = $derived.by(() => {
		const orgs = shown;
		const merchants = data.merchants;
		const total = orgs.reduce((n, o) => n + o.given, 0);
		const outcomes = [
			{ id: 'spent', label: 'Spent', value: orgs.reduce((n, o) => n + o.spent, 0) },
			{ id: 'back', label: 'Came back', value: orgs.reduce((n, o) => n + o.back, 0) },
			{ id: 'left', label: 'Still on cards', value: orgs.reduce((n, o) => n + o.left, 0) }
		];
		const atTotals = merchants.map((_, i) => orgs.reduce((n, o) => n + o.at[i], 0));
		const elsewhere = orgs.reduce((n, o) => n + o.at[merchants.length], 0);
		const shops = [
			...merchants.map((m, i) => ({ id: `m${i}`, label: m.name, value: atTotals[i], href: merchantHref(m.name) })).sort((a, b) => b.value - a.value),
			{ id: 'elsewhere', label: 'Everywhere else', value: elsewhere }
		].filter((m) => m.value > 0);

		const columns: [Side, { id: string; label: string; value: number; href?: string; org?: GrantOrg }[]][] = [
			['org', orgs.map((o, i) => ({ id: `o${i}`, label: o.name, value: o.given, href: o.slug ? `/org/${o.slug}` : undefined, org: o }))],
			['outcome', outcomes.filter((o) => o.value > 0)],
			['merchant', shops]
		];
		// One scale for every column, from the one that needs the most room.
		const scale = Math.min(...columns.map(([side, list]) => (H - GAP[side] * (list.length - 1)) / Math.max(1, list.reduce((n, i) => n + i.value, 0))));
		const nodes = new Map<string, SNode>();
		for (const [side, list] of columns) {
			const height = list.reduce((n, i) => n + i.value * scale, 0) + GAP[side] * (list.length - 1);
			let y = side === 'merchant' ? 0 : (H - height) / 2;
			for (const i of list) {
				const h = Math.max(1, i.value * scale);
				nodes.set(i.id, { ...i, side, y, h, out: y, in: y });
				y += h + GAP[side];
			}
		}
		const links: SLink[] = [];
		const link = (from: SNode | undefined, to: SNode | undefined, value: number, tone: SLink['tone']) => {
			if (!from || !to || value <= 0) return;
			const h = value * scale;
			links.push({ from, to, value, tone, y0: from.out, y1: to.in, h });
			from.out += h;
			to.in += h;
		};
		orgs.forEach((o, i) => {
			const node = nodes.get(`o${i}`);
			link(node, nodes.get('spent'), o.spent, 'spent');
			link(node, nodes.get('back'), o.back, 'back');
			link(node, nodes.get('left'), o.left, 'left');
		});
		for (const s of shops) link(nodes.get('spent'), nodes.get(s.id), s.value, 'spent');
		return { nodes: [...nodes.values()], links, total, outcomes };
	});

	function band(l: SLink) {
		const x0 = X[l.from.side] + NODE;
		const x1 = X[l.to.side];
		const m = (x0 + x1) / 2;
		return `M${x0},${l.y0} C${m},${l.y0} ${m},${l.y1} ${x1},${l.y1} L${x1},${l.y1 + l.h} C${m},${l.y1 + l.h} ${m},${l.y0 + l.h} ${x0},${l.y0 + l.h} Z`;
	}

	const touches = (l: SLink, n: SNode) => l.from === n || l.to === n;
	function dim(l: SLink) {
		if (!hot) return false;
		return 'side' in hot ? !touches(l, hot) : hot !== l;
	}

	function show(e: PointerEvent, text: string, target: SNode | SLink) {
		const box = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
		hover = { text, x: e.clientX - box.left, y: e.clientY - box.top };
		hot = target;
	}
	function hide() {
		hover = null;
		hot = null;
	}
	const pct = (v: number, of: number) => (of > 0 ? `${Math.round((v / of) * 100)}%` : '');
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

<div class="scroll">
	<svg viewBox="-4 -4 {W + 8} {H + 8}" role="img" aria-label="Card grant money from orgs, to what happened to it, to the shops it was spent at">
		<g class="links">
			{#each chart.links as l, i (i)}
				<path
					d={band(l)}
					class={l.tone}
					class:dim={dim(l)}
					role="presentation"
					onpointermove={(e) =>
						show(
							e,
							l.to.side === 'merchant'
								? `${money(l.value)} spent at ${l.to.label}`
								: `${l.from.label}: ${money(l.value)} ${l.tone === 'spent' ? 'spent' : l.tone === 'back' ? 'came back' : 'still on cards'} (${pct(l.value, l.from.value)})`,
							l
						)}
					onpointerleave={hide}
				/>
			{/each}
		</g>
		{#each chart.nodes as n (n.id)}
			<rect
				x={X[n.side]}
				y={n.y}
				width={NODE}
				height={n.h}
				class="node {n.side}"
				class:spent={n.id === 'spent'}
				class:back={n.id === 'back'}
				class:left={n.id === 'left'}
				role="presentation"
				onpointermove={(e) => show(e, `${n.label}: ${money(n.value)}${n.side === 'outcome' ? ` (${pct(n.value, chart.total)})` : ''}`, n)}
				onpointerleave={hide}
				onclick={() => n.side === 'org' && n.org && n.org.slug !== null && (only = only ? null : n.org)}
			/>
			{#if n.h >= 9 || n.side !== 'org'}
				{@const right = n.side !== 'org'}
				<text x={right ? X[n.side] + NODE + 6 : X[n.side] - 6} y={n.y + n.h / 2} text-anchor={right ? 'start' : 'end'} class:big={n.side === 'outcome'}>
					{#if n.href}<a href={n.href}>{n.label}</a>{:else}{n.label}{/if}
					<tspan class="v">{shortMoney(n.value)}</tspan>
				</text>
			{/if}
		{/each}
	</svg>
	{#if hover}<p class="tip" style="left: {hover.x + 12}px; top: {hover.y + 12}px">{hover.text}</p>{/if}
</div>

<p class="muted key">
	<span class="sw spent"></span>Spent <span class="sw back"></span>Came back to the org (returned, canceled or expired) <span class="sw left"></span>Still on
	the cards. Shops come from each grant's spending list; an org's share at each shop is scaled to what its grants spent.
</p>

<details>
	<summary>As a table</summary>
	<table>
		<thead><tr><th>Org</th><th class="num">Grants</th><th class="num">Given</th><th class="num">Spent</th><th class="num">Came back</th><th class="num">Still on cards</th></tr></thead>
		<tbody>
			{#each data.orgs as o (o.name)}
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
	.scroll {
		position: relative;
		overflow-x: auto;
	}
	svg {
		display: block;
		width: 100%;
		min-width: 760px;
		height: auto;
		font-size: 12px;
	}
	.links path {
		opacity: 0.5;
		transition: opacity 0.12s;
	}
	.links path.dim {
		opacity: 0.12;
	}
	path.spent,
	rect.spent,
	.sw.spent {
		fill: var(--accent);
		background: var(--accent);
	}
	path.back,
	rect.back,
	.sw.back {
		fill: var(--green);
		background: var(--green);
	}
	path.left,
	rect.left,
	.sw.left {
		fill: var(--graph-node);
		background: var(--graph-node);
	}
	rect.node {
		fill: var(--accent-ink);
		rx: 2px;
	}
	rect.org {
		cursor: pointer;
	}
	text {
		fill: var(--text);
		dominant-baseline: middle;
	}
	text.big {
		font-weight: 600;
		font-size: 13px;
	}
	text a {
		fill: var(--accent-ink);
	}
	.v {
		fill: var(--muted);
		font-weight: 400;
		font-variant-numeric: tabular-nums;
	}
	.tip {
		position: absolute;
		margin: 0;
		font-size: 0.85rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 6px;
		padding: 0.25rem 0.55rem;
		pointer-events: none;
		white-space: nowrap;
	}
	.key {
		margin: 0.75rem 0;
		line-height: 1.7;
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
	details {
		margin-top: 1rem;
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
</style>

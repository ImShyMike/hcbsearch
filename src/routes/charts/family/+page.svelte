<script lang="ts">
	// Orgs and their sub-organizations, as an icicle or as nested boxes, sized by a measure.
	import { untrack } from 'svelte';
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import { count, money } from '#lib/format.ts';
	import { shortMoney, squarify } from '#lib/charts.ts';
	import type { FamilyOrg } from '#lib/server/charts.ts';

	let { data } = $props();

	interface TNode {
		org: FamilyOrg | null;
		name: string;
		parent: TNode | null;
		children: TNode[];
		depth: number;
		/** Orgs under it, itself included. */
		size: number;
		value: number;
	}

	const MEASURES = {
		orgs: { label: 'Number of orgs', own: () => 1, fmt: (v: number) => `${count(v)} ${v === 1 ? 'org' : 'orgs'}`, short: (v: number) => count(v) },
		raised: { label: 'Money raised', own: (o: FamilyOrg) => o.raised, fmt: money, short: shortMoney },
		balance: { label: 'Balance', own: (o: FamilyOrg) => o.balance, fmt: money, short: shortMoney },
		txns: { label: 'Transactions', own: (o: FamilyOrg) => o.txns, fmt: (v: number) => `${count(v)} transactions`, short: (v: number) => count(v) }
	} as const;
	type Measure = keyof typeof MEASURES;

	let measure = $state<Measure>('orgs');
	let style = $state<'icicle' | 'boxes'>('icicle');

	// Built once: who's under whom. An org listed under one of its own descendants is cut loose at the top.
	const root: TNode = { org: null, name: 'All families', parent: null, children: [], depth: 0, size: 0, value: 0 };
	const byId = new Map<string, TNode>();
	for (const o of untrack(() => data.orgs)) byId.set(o.id, { org: o, name: o.name, parent: null, children: [], depth: 0, size: 0, value: 0 });
	for (const n of byId.values()) {
		let p = n.org!.parent ? byId.get(n.org!.parent) : undefined;
		for (let up = p; up; up = up.org!.parent ? byId.get(up.org!.parent) : undefined) {
			if (up === n) {
				p = undefined;
				break;
			}
		}
		n.parent = p ?? root;
		n.parent.children.push(n);
	}
	(function depths(n: TNode, d: number) {
		n.depth = d;
		n.size = 1;
		for (const c of n.children) {
			depths(c, d + 1);
			n.size += c.size;
		}
	})(root, 0);
	root.size -= 1;
	const parents = [...byId.values()].filter((n) => n.children.length).length;

	function weigh(m: Measure) {
		const own = MEASURES[m].own;
		(function sum(n: TNode): number {
			n.value = (n.org ? own(n.org) : 0) + n.children.reduce((s, c) => s + sum(c), 0);
			n.children.sort((a, b) => b.value - a.value);
			return n.value;
		})(root);
	}
	// Sums every node again when the measure changes; the layouts read this to know when.
	const weighed = $derived.by(() => {
		weigh(measure);
		return measure;
	});

	let focus = $state.raw<TNode>(root);
	let hovered = $state.raw<TNode | null>(null);
	let tip = $state<{ x: number; y: number } | null>(null);

	const path = $derived.by(() => {
		const list: TNode[] = [];
		for (let n: TNode | null = focus; n; n = n.parent) list.unshift(n);
		return list;
	});

	const W = 1160;
	const H = 640;
	const LEVELS = 4;

	// Icicle: the focus's children fill the left column, and each level to the right splits its parent's height.
	// Siblings too thin to see are bundled into one block, or YSWS's hundreds of sub-orgs would vanish.
	const icicle = $derived.by(() => {
		void weighed;
		const out: { n: TNode | null; more: number; x: number; y: number; w: number; h: number }[] = [];
		const col = W / LEVELS;
		(function split(n: TNode, y: number, h: number, level: number) {
			if (level >= LEVELS) return;
			const total = n.children.reduce((s, c) => s + c.value, 0);
			if (total <= 0) return;
			let at = y;
			let thin = 0;
			let thinH = 0;
			for (const c of n.children) {
				const ch = (c.value / total) * h;
				if (ch < 3) {
					thin++;
					thinH += ch;
					continue;
				}
				out.push({ n: c, more: 0, x: level * col, y: at, w: col - 1, h: ch });
				split(c, at, ch, level + 1);
				at += ch;
			}
			if (thin && thinH > 0.3) out.push({ n: null, more: thin, x: level * col, y: at, w: col - 1, h: thinH });
		})(focus, 0, H, 0);
		return out;
	});

	// Boxes: the focus's children as boxes, and inside each, its own children under a name strip, as deep as there's room.
	const boxes = $derived.by(() => {
		void weighed;
		const out: { n: TNode; x: number; y: number; w: number; h: number; level: number; head: boolean }[] = [];
		(function fill(list: TNode[], box: { x: number; y: number; w: number; h: number }, level: number) {
			for (const b of squarify(list, (c) => c.value, box)) {
				const head = b.h > 36 && b.w > 70;
				out.push({ n: b.item, x: b.x, y: b.y, w: b.w, h: b.h, level, head });
				if (level < 4 && b.item.children.length && b.w > 24 && b.h > 24) {
					const top = head ? 17 : 2;
					fill(b.item.children, { x: b.x + 2, y: b.y + top, w: b.w - 4, h: b.h - top - 2 }, level + 1);
				}
			}
		})(focus.children, { x: 0, y: 0, w: W, h: H }, 0);
		return out;
	});

	function pick(n: TNode) {
		if (n.children.length) focus = n;
	}
	function onMove(e: PointerEvent, n: TNode) {
		const box = (e.currentTarget as SVGElement).ownerSVGElement!.parentElement!.getBoundingClientRect();
		tip = { x: e.clientX - box.left, y: e.clientY - box.top };
		hovered = n;
	}
	const fmt = $derived(MEASURES[measure]);
	const fits = (text: string, w: number) => text.length * 6.6 < w - 10;
</script>

<Meta title="Org family tree" description="Organizations on HCB and their sub-organizations." />

<ChartTabs />
<h1>Org family tree</h1>
<p class="muted lede">
	{count(parents)} orgs have sub-organizations, {count(root.size)} orgs in all. Click a block to zoom in.
</p>

<div class="controls">
	<label>Size by <select bind:value={measure}>{#each Object.entries(MEASURES) as [k, m] (k)}<option value={k}>{m.label}</option>{/each}</select></label>
	<span class="seg" role="group" aria-label="Style">
		<button type="button" aria-pressed={style === 'icicle'} onclick={() => (style = 'icicle')}>Icicle</button>
		<button type="button" aria-pressed={style === 'boxes'} onclick={() => (style = 'boxes')}>Boxes</button>
	</span>
</div>

<nav class="crumbs" aria-label="Zoomed into">
	{#each path as n, i (i)}
		{#if i}<span class="sep">/</span>{/if}
		{#if n === focus}<strong>{n.name}</strong>{:else}<button type="button" onclick={() => (focus = n)}>{n.name}</button>{/if}
	{/each}
	{#if focus.org?.slug}<a class="open" href="/org/{focus.org.slug}">Open page</a>{/if}
</nav>

<div class="wrap">
	<svg viewBox="0 0 {W} {H}" role="img" aria-label="Orgs and their sub-organizations, sized by {fmt.label.toLowerCase()}" onpointerleave={() => ((hovered = null), (tip = null))}>
		{#if style === 'icicle'}
			{#each icicle as r, i (r.n ?? i)}
				{#if r.n}
					{@const n = r.n}
					<g
						class="cell"
						class:leaf={!n.children.length}
						class:hot={hovered === n}
						style="--depth: {n.depth - focus.depth - 1}"
						role="presentation"
						onpointermove={(e) => onMove(e, n)}
						onclick={() => pick(n)}
					>
						<rect x={r.x} y={r.y} width={r.w} height={Math.max(0.5, r.h - 1)} />
						{#if r.h >= 15 && fits(n.name, r.w)}
							<text x={r.x + 6} y={r.y + Math.min(r.h / 2, 12)}>{n.name} <tspan class="v">{fmt.short(n.value)}</tspan></text>
						{/if}
					</g>
				{:else}
					<g class="cell more" role="presentation" onpointermove={() => ((hovered = null), (tip = null))}>
						<rect x={r.x} y={r.y} width={r.w} height={Math.max(0.5, r.h - 1)} />
						{#if r.h >= 15}<text x={r.x + 6} y={r.y + Math.min(r.h / 2, 12)}>{count(r.more)} more</text>{/if}
					</g>
				{/if}
			{/each}
		{:else}
			{#each boxes as b (b.n)}
				<g
					class="cell"
					class:leaf={!b.n.children.length}
					class:hot={hovered === b.n}
					style="--depth: {b.level}"
					role="presentation"
					onpointermove={(e) => onMove(e, b.n)}
					onclick={(e) => {
						e.stopPropagation();
						pick(b.n);
					}}
				>
					<rect x={b.x} y={b.y} width={Math.max(0, b.w - 1)} height={Math.max(0, b.h - 1)} />
					{#if b.head && fits(b.n.name, b.w)}
						<text x={b.x + 5} y={b.y + 9} class:head={b.level === 0}>{b.n.name} <tspan class="v">{fmt.short(b.n.value)}</tspan></text>
					{:else if b.h >= 16 && fits(b.n.name, b.w)}
						<text x={b.x + 4} y={b.y + 9}>{b.n.name}</text>
					{/if}
				</g>
			{/each}
		{/if}
	</svg>
	{#if hovered && tip}
		<p class="tip" style="left: {Math.min(tip.x + 12, W - 260)}px; top: {tip.y + 12}px">
			<strong>{hovered.name}</strong><br />
			{fmt.fmt(hovered.value)}{#if hovered.children.length} with {count(hovered.size - 1)} sub-orgs{/if}
		</p>
	{/if}
</div>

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
		margin: 0 0 0.8rem;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
		align-items: center;
		font-size: 0.88rem;
		margin-bottom: 0.6rem;
	}
	select {
		font: inherit;
		margin-left: 0.3rem;
		padding: 0.2rem 0.4rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
	}
	.seg {
		display: inline-flex;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		overflow: hidden;
	}
	.seg button {
		font: inherit;
		padding: 0.25rem 0.7rem;
		border: 0;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.seg button + button {
		border-left: 1px solid var(--border-strong);
	}
	.seg button[aria-pressed='true'] {
		background: var(--accent);
		color: var(--on-accent);
	}
	.crumbs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: baseline;
		font-size: 0.88rem;
		margin-bottom: 0.5rem;
		min-height: 1.4rem;
	}
	.crumbs button {
		all: unset;
		cursor: pointer;
		color: var(--accent-ink);
	}
	.crumbs button:hover {
		text-decoration: underline;
	}
	.crumbs button:focus-visible {
		outline: 2px solid var(--accent-ink);
	}
	.sep {
		color: var(--muted);
	}
	.open {
		margin-left: auto;
	}
	.wrap {
		position: relative;
		overflow-x: auto;
	}
	svg {
		display: block;
		width: 100%;
		min-width: 720px;
		height: auto;
		font-size: 11px;
	}
	.cell {
		cursor: pointer;
	}
	.cell rect {
		/* Deeper levels are paler, so the tree reads from the outside in. Toward white in both themes,
		   so the deep purple names stay readable on them. */
		fill: color-mix(in srgb, var(--accent), #fff calc(var(--depth) * 22%));
		stroke: var(--bg);
		stroke-width: 0.5;
	}
	.cell.leaf rect {
		fill: var(--surface);
		fill-opacity: 1;
		stroke: var(--border-strong);
	}
	.cell.more {
		cursor: default;
	}
	.cell.more rect {
		fill: var(--graph-node-dim);
	}
	.cell.more text {
		fill: var(--muted);
	}
	.cell.hot rect {
		fill: var(--on-accent);
	}
	.cell.hot text,
	.cell.hot .v {
		fill: #fff;
	}
	text {
		fill: var(--on-accent);
		dominant-baseline: middle;
		pointer-events: none;
	}
	.cell.leaf text {
		fill: var(--text);
	}
	text.head {
		font-weight: 600;
	}
	.v {
		fill: var(--on-accent);
		opacity: 0.7;
		font-variant-numeric: tabular-nums;
	}
	.tip {
		position: absolute;
		margin: 0;
		font-size: 0.85rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 6px;
		padding: 0.3rem 0.55rem;
		pointer-events: none;
		max-width: 260px;
	}
</style>

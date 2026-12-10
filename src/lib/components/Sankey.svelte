<script lang="ts" module>
	export type Tone = 'accent' | 'green' | 'gray' | 'ink';
	export interface SankeyNode {
		id: string;
		label: string;
		value: number;
		href?: string;
		/** Shown when hovered, in place of the label and value. */
		tip?: string;
		/** Clicking it calls onpick. */
		pick?: boolean;
		tone?: Tone;
		strong?: boolean;
		/** No name beside it, for a bar the chart's caption already names. */
		bare?: boolean;
	}
	export interface SankeyLink {
		from: string;
		to: string;
		value: number;
		tone: Tone;
		tip: string;
	}
</script>

<script lang="ts">
	// A flow chart in columns: each node as tall as its money, and bands as wide as what flows between them.
	import { money } from '#lib/format.ts';
	import { shortMoney, tipAt } from '#lib/charts.ts';

	let {
		columns,
		links,
		label,
		width = 800,
		height = 820,
		left = 250,
		right = 210,
		min = 640,
		onpick
	}: {
		columns: SankeyNode[][];
		links: SankeyLink[];
		label: string;
		width?: number;
		height?: number;
		/** Room for the first column's names. */
		left?: number;
		/** Room for the last column's names. */
		right?: number;
		/** The narrowest it draws; below that it scrolls sideways. */
		min?: number;
		onpick?: (id: string) => void;
	} = $props();

	const NODE = 12;
	/** The least room between two names in a column, so small rows keep a readable label. */
	const ROW = 16;

	/** Where each node of a column starts at a given scale, and where the column ends. */
	function stack(list: SankeyNode[], scale: number, gap: number) {
		const ys: number[] = [];
		let y = 0;
		let mid = -Infinity;
		for (const n of list) {
			const h = Math.max(1, n.value * scale);
			// Far enough below the last one, and its middle far enough below the last middle.
			y = Math.max(y, mid + ROW - h / 2);
			ys.push(y);
			mid = y + h / 2;
			y += h + gap;
		}
		return { ys, end: y - gap };
	}

	interface Placed extends SankeyNode {
		col: number;
		x: number;
		y: number;
		h: number;
		out: number;
		in: number;
	}
	interface Band extends SankeyLink {
		a: Placed;
		b: Placed;
		y0: number;
		y1: number;
		h: number;
	}

	const chart = $derived.by(() => {
		const xs = columns.map((_, i) => (columns.length === 1 ? left : left + ((width - right - NODE - left) * i) / (columns.length - 1)));
		// More room between nodes the more columns' names have to fit beside them.
		const gaps = columns.map((list) => Math.min(16, Math.max(4, (height * 0.25) / Math.max(1, list.length))));
		// The biggest scale at which every column fits, found by halving (the row minimum makes it no simple sum).
		const fits = (s: number) => columns.every((list, i) => stack(list, s, gaps[i]).end <= height);
		let [lo, hi] = [0, Math.min(...columns.map((list) => height / Math.max(1, list.reduce((n, x) => n + x.value, 0))))];
		for (let i = 0; i < 40; i++) {
			const mid = (lo + hi) / 2;
			if (fits(mid)) lo = mid;
			else hi = mid;
		}
		const scale = lo;
		const byId = new Map<string, Placed>();
		columns.forEach((list, c) => {
			const { ys, end } = stack(list, scale, gaps[c]);
			const top = (height - end) / 2;
			list.forEach((n, i) => {
				const y = top + ys[i];
				byId.set(n.id, { ...n, col: c, x: xs[c], y, h: Math.max(1, n.value * scale), out: y, in: y });
			});
		});
		const bands: Band[] = [];
		for (const l of links) {
			const a = byId.get(l.from);
			const b = byId.get(l.to);
			if (!a || !b || l.value <= 0) continue;
			const h = l.value * scale;
			bands.push({ ...l, a, b, y0: a.out, y1: b.in, h });
			a.out += h;
			b.in += h;
		}
		return { nodes: [...byId.values()], bands, last: columns.length - 1 };
	});

	function path(l: Band) {
		const x0 = l.a.x + NODE;
		const x1 = l.b.x;
		const m = (x0 + x1) / 2;
		return `M${x0},${l.y0} C${m},${l.y0} ${m},${l.y1} ${x1},${l.y1} L${x1},${l.y1 + l.h} C${m},${l.y1 + l.h} ${m},${l.y0 + l.h} ${x0},${l.y0 + l.h} Z`;
	}

	/** A line through the middle of a band, for its hover strip. */
	function middle(l: Band) {
		const x0 = l.a.x + NODE;
		const x1 = l.b.x;
		const m = (x0 + x1) / 2;
		const [y0, y1] = [l.y0 + l.h / 2, l.y1 + l.h / 2];
		return `M${x0},${y0} C${m},${y0} ${m},${y1} ${x1},${y1}`;
	}
	// Thin bands go on top, so they can be hovered where they cross wide ones.
	const strips = $derived([...chart.bands].sort((a, b) => b.h - a.h));
	const HIT = 8;

	// Raw, so it stays the same object as the chart's nodes and bands (a proxy would never compare equal).
	let hot = $state.raw<Placed | Band | null>(null);
	let tip = $state<{ text: string; style: string } | null>(null);
	let box: HTMLDivElement;

	function show(e: PointerEvent, text: string, target: Placed | Band) {
		const r = box.getBoundingClientRect();
		tip = { text, style: tipAt(e.clientX - r.left, e.clientY - r.top, r) };
		hot = target;
	}
	function hide() {
		tip = null;
		hot = null;
	}
	// What the hovered bar or band is part of: everything that flows into it, and everything it flows on to.
	const trail = $derived.by(() => {
		if (!hot) return null;
		const bands = new Set<Band>();
		const nodes = new Set<Placed>();
		const up = (n: Placed) => {
			nodes.add(n);
			for (const l of chart.bands) if (l.b === n && !bands.has(l)) bands.add(l), up(l.a);
		};
		const down = (n: Placed) => {
			nodes.add(n);
			for (const l of chart.bands) if (l.a === n && !bands.has(l)) bands.add(l), down(l.b);
		};
		if ('col' in hot) {
			up(hot);
			down(hot);
		} else {
			bands.add(hot);
			up(hot.a);
			down(hot.b);
		}
		return { bands, nodes };
	});
	const dim = (l: Band) => !!trail && !trail.bands.has(l);
	const off = (n: Placed) => !!trail && !trail.nodes.has(n);
</script>

<div class="sankey" bind:this={box}>
	<!-- Links in an SVG break the preload-on-scroll observer (it reads an SVG link's href as a string), so these preload on hover. -->
	<svg
		viewBox="-4 -4 {width + 8} {height + 8}"
		role="img"
		aria-label={label}
		style:max-width="{width + 60}px"
		style:min-width="{min}px"
		style:height="{height + 8}px"
		data-sveltekit-preload-code="hover"
	>
		<g>
			{#each chart.bands as l, i (i)}
				<path d={path(l)} class="band {l.tone}" class:dim={dim(l)} />
			{/each}
		</g>
		<!-- What the pointer hits: a strip along each band at least HIT tall, and each bar padded the same way. -->
		<g>
			{#each strips as l, i (i)}
				<path
					d={middle(l)}
					class="strip"
					stroke-width={Math.max(HIT, l.h)}
					role="presentation"
					onpointermove={(e) => show(e, l.tip, l)}
					onpointerleave={hide}
				/>
			{/each}
		</g>
		{#each chart.nodes as n (n.id)}
			{@const tipText = n.tip ?? `${n.label}: ${money(n.value)}`}
			<rect x={n.x} y={n.y} width={NODE} height={n.h} class="node {n.tone ?? ''}" class:off={off(n)} />
			<rect
				x={n.x - 3}
				y={n.y + n.h / 2 - Math.max(HIT, n.h) / 2}
				width={NODE + 6}
				height={Math.max(HIT, n.h)}
				class="pad"
				class:pick={n.pick}
				role="presentation"
				onpointermove={(e) => show(e, tipText, n)}
				onpointerleave={hide}
				onclick={() => n.pick && onpick?.(n.id)}
			/>
			{#if !n.bare}<text
				x={n.col !== 0 ? n.x + NODE + 6 : n.x - 6}
				y={n.y + n.h / 2}
				text-anchor={n.col !== 0 ? 'start' : 'end'}
				class:strong={n.strong}
				class:off={off(n)}
				role="presentation"
				onpointermove={(e) => show(e, tipText, n)}
				onpointerleave={hide}
			>
				<!-- SvelteKit's viewport preload breaks on SVG links (it reads .href as a string), so these preload on hover. -->
				{#if n.href}<a href={n.href} data-sveltekit-preload-code="hover">{n.label}</a>{:else}{n.label}{/if}
				<tspan class="v">{shortMoney(n.value)}</tspan>
			</text>{/if}
		{/each}
	</svg>
	{#if tip}<p class="tip" style={tip.style}>{tip.text}</p>{/if}
</div>

<style>
	.sankey {
		position: relative;
		overflow-x: auto;
	}
	svg {
		display: block;
		width: 100%;
		font-size: 12px;
	}
	.band {
		pointer-events: none;
		opacity: 0.5;
		transition: opacity 0.12s;
	}
	.band.dim {
		opacity: 0.12;
	}
	.accent {
		fill: var(--accent);
	}
	.green {
		fill: var(--green);
	}
	.gray {
		fill: var(--graph-node);
	}
	.ink {
		fill: var(--chart-recurring);
	}
	rect.node {
		rx: 2px;
		pointer-events: none;
		transition: opacity 0.12s;
	}
	rect.node.off,
	text.off {
		opacity: 0.3;
	}
	text {
		transition: opacity 0.12s;
	}
	.strip {
		fill: none;
		stroke: transparent;
		pointer-events: stroke;
	}
	.pad {
		fill: transparent;
	}
	rect.node:not(.accent, .green, .gray, .ink) {
		fill: var(--accent-ink);
	}
	rect.pick {
		cursor: pointer;
	}
	text {
		fill: var(--text);
		dominant-baseline: middle;
		/* A halo, so names stay readable where they cross the bands. */
		paint-order: stroke;
		stroke: var(--bg);
		stroke-width: 3px;
		stroke-linejoin: round;
	}
	text.strong {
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
</style>

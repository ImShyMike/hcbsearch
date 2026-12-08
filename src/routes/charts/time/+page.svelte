<script lang="ts">
	// When money moves: transactions by weekday and hour, as a grid and as a 24 hour clock.
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import { count, money } from '#lib/format.ts';
	import { tipAt } from '#lib/charts.ts';

	let { data } = $props();

	const KINDS = {
		all: 'Everything',
		card: 'Card swipes',
		in: 'Donations and invoices',
		transfer: 'Transfers'
	} as const;
	type Kind = keyof typeof KINDS;
	const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
	const hourLabel = (h: number) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`);

	let kind = $state<Kind>('card');
	let by = $state<'n' | 'amount'>('n');

	/** [kind][dow][hour] → { n, amount } */
	const grid = (() => {
		const empty = () => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ n: 0, amount: 0 })));
		const out = { all: empty(), card: empty(), in: empty(), transfer: empty() } as Record<Kind, { n: number; amount: number }[][]>;
		for (const c of data.cells) {
			for (const k of ['all', c.kind] as const) {
				if (!(k in out)) continue;
				const cell = out[k as Kind][c.dow][c.hour];
				cell.n += c.n;
				cell.amount += c.amount;
			}
		}
		return out;
	})();

	const cells = $derived(grid[kind]);
	const value = (c: { n: number; amount: number }) => (by === 'n' ? c.n : c.amount);
	const max = $derived(Math.max(1, ...cells.flat().map(value)));
	// From the quietest hour to the busiest, or card swipes, busy at every hour, come out one flat color.
	const min = $derived(Math.min(...cells.flat().map(value)));
	const shade = (v: number) => 0.08 + 0.92 * ((v - min) / Math.max(1, max - min));
	const total = $derived(cells.flat().reduce((s, c) => s + value(c), 0));
	const perHour = $derived(Array.from({ length: 24 }, (_, h) => cells.reduce((s, d) => s + value(d[h]), 0)));
	const perDay = $derived(cells.map((d) => d.reduce((s, c) => s + value(c), 0)));
	const fmt = (v: number) => (by === 'n' ? count(v) : money(v));

	let tip = $state<{ text: string; style: string } | null>(null);
	function show(e: PointerEvent, text: string) {
		const box = (e.currentTarget as Element).closest('.figure')!.getBoundingClientRect();
		tip = { text, style: tipAt(e.clientX - box.left, e.clientY - box.top, box) };
	}

	// Grid sizes, in viewBox units.
	const CW = 34;
	const CH = 26;
	const LEFT = 90;
	const TOP = 22;
	const BAR = 60;
	const GW = LEFT + 24 * CW + 12 + BAR;
	const GH = TOP + 7 * CH + 12 + BAR;

	// The clock: each kind's share of its day, hour by hour, round a circle with midnight at the top.
	const R = 170;
	const CX = 230;
	const CY = 220;
	const clockKinds: Exclude<Kind, 'all'>[] = ['card', 'in', 'transfer'];
	const shares = $derived(
		Object.fromEntries(
			clockKinds.map((k) => {
				const hours = Array.from({ length: 24 }, (_, h) => grid[k].reduce((s, d) => s + value(d[h]), 0));
				const sum = hours.reduce((a, b) => a + b, 0) || 1;
				return [k, hours.map((v) => v / sum)];
			})
		) as Record<Exclude<Kind, 'all'>, number[]>
	);
	const topShare = $derived(Math.max(...Object.values(shares).flat()));
	const point = (h: number, share: number) => {
		const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
		const r = 24 + (share / topShare) * (R - 24);
		return [CX + Math.cos(a) * r, CY + Math.sin(a) * r];
	};
	const ring = (k: Exclude<Kind, 'all'>) => shares[k].map((s, h) => point(h, s).join(',')).join(' ');
	const busiest = (k: Exclude<Kind, 'all'>) => shares[k].indexOf(Math.max(...shares[k]));
</script>

<Meta title="When money moves" description="Transactions on HCB by weekday and hour of the day." />

<ChartTabs />
<h1>When money moves</h1>
<p class="muted lede">Every transaction with a time of day, by weekday and hour in Eastern time, where HCB is. HCB's own fees go out in one batch each evening, so they're left out.</p>

<div class="controls">
	<span class="seg" role="group" aria-label="Kind">
		{#each Object.entries(KINDS) as [k, label] (k)}
			<button type="button" aria-pressed={kind === k} onclick={() => (kind = k as Kind)}>{label}</button>
		{/each}
	</span>
	<span class="seg" role="group" aria-label="Count">
		<button type="button" aria-pressed={by === 'n'} onclick={() => (by = 'n')}>How many</button>
		<button type="button" aria-pressed={by === 'amount'} onclick={() => (by = 'amount')}>How much</button>
	</span>
</div>

<div class="figure" role="presentation" onpointerleave={() => (tip = null)}>
	<svg viewBox="0 0 {GW} {GH}" class="grid" role="img" aria-label="{KINDS[kind]} by weekday and hour">
		{#each [0, 3, 6, 9, 12, 15, 18, 21] as h (h)}
			<text x={LEFT + h * CW + CW / 2} y={TOP - 8} class="axis" text-anchor="middle">{hourLabel(h)}</text>
		{/each}
		{#each cells as day, d (d)}
			<text x={LEFT - 8} y={TOP + d * CH + CH / 2} class="axis" text-anchor="end">{DAYS[d]}</text>
			{#each day as c, h (h)}
				<rect
					x={LEFT + h * CW + 1}
					y={TOP + d * CH + 1}
					width={CW - 2}
					height={CH - 2}
					rx="3"
					class="cell"
					style="fill-opacity: {shade(value(c))}"
					role="presentation"
					onpointermove={(e) => show(e, `${DAYS[d]} ${hourLabel(h)}: ${count(c.n)} ${c.n === 1 ? 'transaction' : 'transactions'}, ${money(c.amount)}`)}
				/>
			{/each}
			<rect x={LEFT + 24 * CW + 12} y={TOP + d * CH + 5} width={(perDay[d] / Math.max(...perDay)) * BAR} height={CH - 10} rx="2" class="bar" />
		{/each}
		{#each perHour as v, h (h)}
			{@const bh = (v / Math.max(...perHour)) * BAR}
			<rect
				x={LEFT + h * CW + 4}
				y={TOP + 7 * CH + 12}
				width={CW - 8}
				height={bh}
				rx="2"
				class="bar"
				role="presentation"
				onpointermove={(e) => show(e, `${hourLabel(h)} to ${hourLabel((h + 1) % 24)}: ${fmt(v)} (${Math.round((v / total) * 100)}% of the day)`)}
			/>
		{/each}
	</svg>

	<div class="clock-row">
		<svg viewBox="0 0 {CX * 2} {CY * 2}" class="clock" role="img" aria-label="Share of each kind's transactions per hour, round a 24 hour clock">
			{#each [0.25, 0.5, 0.75, 1] as f (f)}
				<circle cx={CX} cy={CY} r={24 + f * (R - 24)} class="guide" />
			{/each}
			{#each Array.from({ length: 24 }, (_, h) => h) as h (h)}
				{@const [x, y] = point(h, topShare * 1.12)}
				{#if h % 3 === 0}<text {x} {y} class="axis" text-anchor="middle">{hourLabel(h)}</text>{/if}
			{/each}
			{#each clockKinds as k (k)}
				<polygon points={ring(k)} class="line {k}" />
			{/each}
		</svg>
		<div class="clock-key">
			<p class="muted">Each line is one kind's share of its day, hour by hour, so the shapes compare even though card swipes far outnumber the rest.</p>
			<ul>
				{#each clockKinds as k (k)}
					<li><span class="sw {k}"></span>{KINDS[k]}: busiest {hourLabel(busiest(k))} to {hourLabel((busiest(k) + 1) % 24)}</li>
				{/each}
			</ul>
		</div>
	</div>
	{#if tip}<p class="tip" style={tip.style}>{tip.text}</p>{/if}
</div>

<p class="muted">{fmt(total)} {by === 'n' ? 'transactions' : 'moved'} in all. Darker squares are busier hours; the bars total each weekday and hour.</p>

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
		max-width: 60rem;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-bottom: 1rem;
		font-size: 0.88rem;
	}
	.seg {
		display: inline-flex;
		flex-wrap: wrap;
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
	.figure {
		position: relative;
		overflow-x: auto;
	}
	svg {
		display: block;
		font-size: 12px;
	}
	.grid {
		width: 100%;
		min-width: 720px;
		height: auto;
	}
	.cell {
		fill: var(--accent-ink);
	}
	.bar {
		fill: var(--graph-node);
	}
	.axis {
		fill: var(--muted);
		dominant-baseline: middle;
	}
	.clock-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem 2rem;
		margin-top: 1.5rem;
	}
	.clock {
		width: min(460px, 100%);
		height: auto;
	}
	.guide {
		fill: none;
		stroke: var(--border);
	}
	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.line.card,
	.sw.card {
		stroke: var(--accent-ink);
		background: var(--accent-ink);
	}
	.line.in,
	.sw.in {
		stroke: var(--green);
		background: var(--green);
	}
	.line.transfer,
	.sw.transfer {
		stroke: var(--muted);
		background: var(--muted);
		stroke-dasharray: 5 4;
	}
	.clock-key {
		max-width: 24rem;
		font-size: 0.9rem;
	}
	.clock-key ul {
		list-style: none;
		padding: 0;
		margin: 0.6rem 0 0;
		display: grid;
		gap: 0.4rem;
	}
	.sw {
		display: inline-block;
		width: 1.2em;
		height: 3px;
		margin-right: 0.5em;
		vertical-align: middle;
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

<script lang="ts">
	// Bars over time that zoom and pan like a map: scrolling or pinching zooms around the pointer, dragging sideways
	// pans, double-click resets. Days add up into weeks, months or years in the browser; counts that can't be added
	// up (different people in a week) come already counted per unit. A part of each bar (new people among everyone
	// active) can sit at its bottom in the darker color. What's shown goes in the address under the chart's id.
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { count, money } from '#lib/format.ts';
	import { UNITS, bucketCount, bucketLabel, buckets, dateOf, dayNum, type Bucket, type TimeRow, type Unit } from '#lib/time-buckets.ts';
	import { keepInUrl } from '#lib/url-state.ts';
	import { saveChartWidth, type View } from '#lib/view.ts';

	let {
		id,
		rows,
		units,
		label,
		partLabel,
		restLabel,
		total,
		amountLabel,
		amountTotal,
		hint = false
	}: {
		/** Its key in the address, unique on the page. */
		id: string;
		/** One row a day, added up into buckets. */
		rows?: TimeRow[];
		/** Rows already counted per unit, for counts that can't be added up. */
		units?: Record<Unit, TimeRow[]>;
		/** What a bar counts, as the hover says it: "New organizations". */
		label: string;
		/** The part at the bottom of each bar, when there is one: "First time". */
		partLabel?: string;
		/** The rest of each bar, beside the part: "Spent before". */
		restLabel?: string;
		/** The running count after the hover's number: "organizations by then". */
		total: string;
		/** Offers plotting the money behind each bar, named like this: "Dollars given". */
		amountLabel?: string;
		/** The running money after its number: "given by then". */
		amountTotal?: string;
		/** Shows how to zoom and pan under the chart; once a page is plenty. */
		hint?: boolean;
	} = $props();

	const BAR_H = 140;
	const PAD = 14; // room for the top value
	const MIN_SPAN = 14; // days, the closest zoom

	const source = (u: Unit) => (units ? units[u] : (rows ?? []));
	const first = $derived(source('day')[0]?.d ?? dateOf(dayNum(new Date().toISOString().slice(0, 10)) - 365));
	const today = dayNum(new Date().toISOString().slice(0, 10));
	const start = $derived(dayNum(first));
	const end = today + 1;

	// From the address: "amount,week,2025-01-01..2025-06-30", every part optional.
	const saved = untrack(() => (page.url.searchParams.get(id) ?? '').split(','));
	const savedRange = saved.find((p) => /^\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d$/.test(p))?.split('..').map(dayNum);
	let metric = $state<'count' | 'amount'>(untrack(() => (amountLabel && saved.includes('amount') ? 'amount' : 'count')));
	let picked = $state<Unit | null>(UNITS.find((u) => saved.includes(u)) ?? null);
	let lo = $state(untrack(() => (savedRange ? Math.max(start, savedRange[0]) : start)));
	let hi = $state(untrack(() => (savedRange ? Math.min(end, savedRange[1] + 1) : end)));

	let width = $state((page.data.view as View | undefined)?.chartWidth ?? 0);
	$effect(() => {
		if (width > 0) saveChartWidth(width);
	});

	const zoomed = $derived(lo > start + 0.5 || hi < end - 0.5);
	// A unit fits when its bars get at least 2px; the automatic one gives each bar about 6px.
	const fits = (u: Unit) => width <= 0 || bucketCount(lo, hi, u) <= width / 2;
	const auto = $derived(UNITS.find((u) => width <= 0 || bucketCount(lo, hi, u) <= width / 6) ?? 'year');
	// A picked unit steps aside while it would draw fewer than 3 bars or not fit; it comes back on zooming out.
	const unit = $derived(picked && fits(picked) && bucketCount(lo, hi, picked) >= 3 ? picked : auto);

	const shown = $derived(buckets(source(unit), unit, lo, hi));
	const value = (b: Bucket) => (metric === 'amount' ? b.cents : b.n);
	const hasPart = $derived(metric === 'count' && source(unit).some((r) => r.part !== undefined));
	const max = $derived(Math.max(1, ...shown.map(value)));
	const x = (day: number) => ((day - lo) / (hi - lo)) * width;
	const y = (v: number) => PAD + (BAR_H - PAD) * (1 - v / max);

	// Running totals: everything up to the end of a bucket, not only what's on screen. With a part, the part is
	// what's new in each bucket (first-time people), so only it adds up.
	const running = $derived.by(() => {
		const list = source(unit);
		const ends = list.map((r) => dayNum(r.d));
		const sums: number[] = [];
		const cents: number[] = [];
		list.forEach((r, i) => {
			sums.push((sums[i - 1] ?? 0) + (hasPart || r.part !== undefined ? (r.part ?? 0) : r.n));
			cents.push((cents[i - 1] ?? 0) + (r.cents ?? 0));
		});
		return (to: number) => {
			let a = 0;
			let b = ends.length;
			while (a < b) {
				const m = (a + b) >> 1;
				if (ends[m] < to) a = m + 1;
				else b = m;
			}
			return { n: sums[a - 1] ?? 0, cents: cents[a - 1] ?? 0 };
		};
	});

	// Axis labels about every 80px, on round dates.
	const ticks = $derived.by(() => {
		if (width <= 0) return [];
		const steps: [Unit, number][] = [['day', 1], ['week', 1], ['week', 2], ['month', 1], ['month', 3], ['month', 6], ['year', 1], ['year', 2], ['year', 5]];
		const [u, step] = steps.find(([u, s]) => bucketCount(lo, hi, u) / s <= width / 80) ?? ['year', 10];
		const out: { at: number; label: string }[] = [];
		const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
		const monthName = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
		buckets([], u, lo, hi).forEach((b, i) => {
			const [yr, mo] = b.d.split('-').map(Number);
			if (u === 'year' && yr % step) return;
			if (u === 'month' && (mo - 1) % step) return;
			if (u === 'week' && i % step) return;
			if (b.from < lo || x(b.from) > width - 30) return;
			const date = new Date(`${b.d}T00:00:00Z`);
			const text = u === 'year' || (u === 'month' && mo === 1) ? String(yr) : u === 'month' ? monthName.format(date) : short.format(date);
			out.push({ at: x(b.from), label: text });
		});
		return out;
	});

	// $1.2k, $34k, $5.6M: the axis only needs a sense of size.
	function shortMoney(cents: number) {
		const d = Math.abs(cents) / 100;
		const [n, suffix] = d >= 1e6 ? [d / 1e6, 'M'] : d >= 1e3 ? [d / 1e3, 'k'] : [d, ''];
		return `$${n >= 10 || !suffix ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')}${suffix}`;
	}

	/** Zooms by `f` (below 1 is in) around the day `at`, kept inside the data. */
	function zoomAt(at: number, f: number, from = { lo, hi }) {
		const span = Math.min(end - start, Math.max(MIN_SPAN, (from.hi - from.lo) * f));
		const left = at - (at - from.lo) * (span / (from.hi - from.lo));
		place(left, left + span);
	}
	function place(a: number, b: number) {
		const span = b - a;
		if (a < start) [a, b] = [start, start + span];
		if (b > end) [a, b] = [end - span, end];
		lo = Math.max(start, a);
		hi = Math.min(end, b);
	}
	function reset() {
		lo = start;
		hi = end;
	}

	// Pointers: one drags (pans), two pinch (zoom). A tap shows a bucket on touch screens.
	let box: HTMLElement;
	let hover = $state<number | null>(null);
	const pointers = new Map<number, number>();
	let grab: { x: number; lo: number; hi: number; dist: number; moved: boolean } | null = null;
	const xAt = (e: PointerEvent | WheelEvent) => e.clientX - box.getBoundingClientRect().left;
	const dayAt = (px: number) => lo + (px / width) * (hi - lo);
	const bucketAt = (px: number) => {
		const day = dayAt(px);
		const i = shown.findIndex((b) => b.from <= day && day < b.to);
		return i < 0 ? null : i;
	};

	function down(e: PointerEvent) {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		pointers.set(e.pointerId, xAt(e));
		try {
			box.setPointerCapture(e.pointerId);
		} catch {
			// Already gone (a fast tap): the drag still works while the pointer stays over the chart.
		}
		const xs = [...pointers.values()];
		grab = { x: xs.reduce((a, b) => a + b, 0) / xs.length, lo, hi, dist: xs.length > 1 ? Math.abs(xs[0] - xs[1]) : 0, moved: false };
	}
	function move(e: PointerEvent) {
		if (!pointers.has(e.pointerId)) {
			if (e.pointerType === 'mouse') hover = e.offsetY <= BAR_H ? bucketAt(xAt(e)) : null;
			return;
		}
		pointers.set(e.pointerId, xAt(e));
		if (!grab) return;
		const xs = [...pointers.values()];
		if (xs.length > 1 && grab.dist > 0) {
			const mid = (xs[0] + xs[1]) / 2;
			const at = grab.lo + (mid / width) * (grab.hi - grab.lo);
			zoomAt(at, grab.dist / Math.max(1, Math.abs(xs[0] - xs[1])), grab);
			grab.moved = true;
			return;
		}
		const dx = xs[0] - grab.x;
		if (Math.abs(dx) > 3) grab.moved = true;
		if (grab.moved) {
			hover = null;
			const shift = (-dx / width) * (grab.hi - grab.lo);
			place(grab.lo + shift, grab.hi + shift);
		}
	}
	function up(e: PointerEvent) {
		pointers.delete(e.pointerId);
		if (grab && !grab.moved && e.pointerType !== 'mouse') hover = bucketAt(xAt(e));
		if (pointers.size) {
			const xs = [...pointers.values()];
			grab = { x: xs[0], lo, hi, dist: 0, moved: true };
		} else grab = null;
	}

	// Scrolling over the chart zooms it around the pointer, like a map; scrolling sideways (a trackpad swipe or
	// Shift+scroll) moves through time. Once it can't zoom out any further, scrolling down goes to the page again,
	// so a chart never traps the page. Trackpad pinches arrive as Ctrl+scroll and zoom the same way.
	$effect(() => {
		const wheel = (e: WheelEvent) => {
			// Firefox counts mouse wheels in lines and some mice in pages; this makes them pixels like everyone else.
			const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
			let dx = e.deltaX * unit;
			let dy = e.deltaY * unit;
			if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
			if (Math.abs(dx) > Math.abs(dy)) {
				if (!zoomed) return;
				e.preventDefault();
				const shift = (dx / width) * (hi - lo);
				place(lo + shift, hi + shift);
				return;
			}
			if (!dy || (dy > 0 && !zoomed) || (dy < 0 && hi - lo <= MIN_SPAN)) return;
			e.preventDefault();
			// A wheel notch (100px) zooms about 20%; trackpads send many small steps.
			zoomAt(dayAt(xAt(e)), Math.exp(Math.max(-0.5, Math.min(0.5, dy * 0.002))));
		};
		box.addEventListener('wheel', wheel, { passive: false });
		return () => box.removeEventListener('wheel', wheel);
	});

	// Into the address, once things settle: browsers refuse a flood of history updates while panning.
	$effect(() => {
		const parts = [
			metric === 'amount' ? 'amount' : null,
			picked,
			zoomed ? `${dateOf(lo)}..${dateOf(hi - 1)}` : null
		].filter(Boolean);
		const value = parts.length ? parts.join(',') : null;
		const timer = setTimeout(() => untrack(() => keepInUrl({ [id]: value })), 300);
		return () => clearTimeout(timer);
	});

	const tip = $derived(hover === null ? null : shown[hover]);
	const tipLeft = $derived(tip ? Math.min(Math.max((x(tip.from) + x(tip.to)) / 2, 100), Math.max(100, width - 100)) : 0);
</script>

<div class="controls">
	{#if amountLabel}
		<div class="modes" role="group" aria-label="What the bars show">
			<button type="button" aria-pressed={metric === 'count'} onclick={() => (metric = 'count')}>Count</button>
			<button type="button" aria-pressed={metric === 'amount'} onclick={() => (metric = 'amount')}>{amountLabel}</button>
		</div>
	{/if}
	<div class="modes" role="group" aria-label="Bar size">
		{#each UNITS as u (u)}
			<button
				type="button"
				aria-pressed={unit === u}
				disabled={!fits(u)}
				title={fits(u) ? undefined : 'Zoom in to see this'}
				onclick={() => (picked = picked === u ? null : u)}>{u[0].toUpperCase() + u.slice(1)}</button
			>
		{/each}
	</div>
	<div class="zoom">
		<!-- Before + and −, so they stay put when it shows up. -->
		{#if zoomed}<button type="button" class="tool" onclick={reset}>Reset zoom</button>{/if}
		<button type="button" class="tool" aria-label="Zoom in" onclick={() => zoomAt((lo + hi) / 2, 0.5)} disabled={hi - lo <= MIN_SPAN}>+</button>
		<button type="button" class="tool" aria-label="Zoom out" onclick={() => zoomAt((lo + hi) / 2, 2)} disabled={!zoomed}>−</button>
	</div>
</div>

{#if hasPart}
	<div class="legend" aria-hidden="true">
		<span><i class="key part"></i>{partLabel}</span>
		<span><i class="key rest"></i>{restLabel}</span>
	</div>
{/if}

<div
	class="chart"
	class:zoomed
	bind:this={box}
	bind:clientWidth={width}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	onpointerleave={(e) => e.pointerType === 'mouse' && !pointers.size && (hover = null)}
	ondblclick={reset}
	role="presentation"
>
	<svg {width} height={BAR_H + 20} aria-hidden="true">
		<defs>
			<clipPath id="clip-{id}"><rect x="0" y="0" {width} height={BAR_H + 1} /></clipPath>
		</defs>
		{#if width > 0}
			{#if tip}
				<rect class="col" x={x(tip.from)} y="0" width={Math.max(1, x(tip.to) - x(tip.from))} height={BAR_H} clip-path="url(#clip-{id})" />
			{/if}
			<line class="grid" x1="0" x2={width} y1={y(max)} y2={y(max)} />
			<text class="tick" x="0" y={y(max) - 4}>{metric === 'amount' ? shortMoney(max) : count(max)}</text>
			<g clip-path="url(#clip-{id})">
				{#each shown as b (b.d)}
					{@const v = value(b)}
					{#if v > 0}
						{@const band = x(b.to) - x(b.from)}
						{@const gap = band >= 6 ? 2 : band >= 3 ? 1 : 0}
						{@const bx = x(b.from) + gap / 2}
						{@const bw = Math.max(1, band - gap)}
						{@const part = hasPart ? Math.min(b.part, b.n) : 0}
						{@const partH = (part / max) * (BAR_H - PAD)}
						{#if part < v}
							<rect class="rest" class:solid={!hasPart} x={bx} y={y(v)} width={bw} height={Math.max(1, ((v - part) / max) * (BAR_H - PAD) - (partH ? 1 : 0))} rx={Math.min(2, bw / 2)} />
						{/if}
						{#if part > 0}
							<rect class="part" x={bx} y={BAR_H - partH} width={bw} height={Math.max(1, partH)} rx={part === v ? Math.min(2, bw / 2) : 0} />
						{/if}
					{/if}
				{/each}
			</g>
			<line class="base" x1="0" x2={width} y1={BAR_H} y2={BAR_H} />
			{#each ticks as t (t.at)}
				<text class="tick" x={t.at} y={BAR_H + 15}>{t.label}</text>
			{/each}
		{/if}
	</svg>

	{#if tip}
		{@const sofar = tip.from <= today && today < tip.to}
		{@const run = running(tip.to)}
		<div class="tip" style="left: {tipLeft}px">
			<strong>{bucketLabel(tip.d, unit)}{sofar ? ' so far' : ''}</strong>
			{#if metric === 'amount'}
				<span>{amountLabel}: {money(tip.cents)}</span>
				<span>{label}: {count(tip.n)}</span>
			{:else}
				<span>{label}: {count(tip.n)}</span>
				{#if hasPart}
					<span><i class="key part"></i>{partLabel}: {count(tip.part)}</span>
					<span><i class="key rest"></i>{restLabel}: {count(tip.n - tip.part)}</span>
				{/if}
				{#if amountLabel}<span>{amountLabel}: {money(tip.cents)}</span>{/if}
			{/if}
			<span class="muted">{metric === 'amount' ? `${money(run.cents)} ${amountTotal ?? 'by then'}` : `${count(run.n)} ${total}`}</span>
		</div>
	{/if}
</div>
{#if hint}<p class="hint">Scroll over a chart to zoom, drag to move through time, double-click to reset.</p>{/if}

<div class="sr-only">
	<table>
		<thead>
			<tr>
				<th>{unit[0].toUpperCase() + unit.slice(1)}</th>
				<th>{label}</th>
				{#if hasPart}<th>{partLabel}</th>{/if}
				{#if amountLabel}<th>{amountLabel}</th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each shown as b (b.d)}
				{#if b.n}
					<tr>
						<td>{bucketLabel(b.d, unit)}</td>
						<td>{count(b.n)}</td>
						{#if hasPart}<td>{count(b.part)}</td>{/if}
						{#if amountLabel}<td>{money(b.cents)}</td>{/if}
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</div>

<style>
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.5rem;
		margin-bottom: 0.6rem;
	}
	.modes {
		display: flex;
		gap: 1rem;
	}
	.modes button {
		font: inherit;
		font-size: var(--fs-sm);
		padding: 0.15rem 0;
		border: 0;
		border-bottom: 2px solid transparent;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.modes button[aria-pressed='true'] {
		color: var(--text);
		font-weight: 600;
		border-bottom-color: var(--accent-ink);
	}
	.modes button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.zoom {
		display: flex;
		gap: 0.4rem;
		margin-left: auto;
	}
	.tool {
		font: inherit;
		font-size: 0.85rem;
		min-width: 2rem;
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.tool:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		margin-bottom: 0.4rem;
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	.legend span,
	.tip span {
		display: inline-flex;
		align-items: center;
	}
	.key {
		display: inline-block;
		width: 0.6rem;
		height: 0.6rem;
		margin-right: 0.35rem;
		border-radius: 2px;
		forced-color-adjust: none;
	}
	.key.part {
		background: var(--accent-ink);
	}
	/* A faint tint of the part's color, so the part stands out in either theme. */
	.key.rest {
		background: color-mix(in srgb, var(--accent-ink) 35%, transparent);
	}
	.chart {
		position: relative;
		margin-bottom: 1.5rem;
		user-select: none;
		/* Sideways drags pan the chart; up and down still scroll the page. */
		touch-action: pan-y;
	}
	.chart.zoomed {
		cursor: grab;
	}
	.chart.zoomed:active {
		cursor: grabbing;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.col {
		fill: var(--hover);
	}
	.grid {
		stroke: var(--border);
		stroke-dasharray: 2 3;
	}
	.base {
		stroke: var(--border-strong);
	}
	.tick {
		fill: var(--muted);
		font-size: 11px;
		font-variant-numeric: tabular-nums;
	}
	rect.part,
	rect.rest.solid {
		fill: var(--accent-ink);
	}
	rect.rest {
		fill: color-mix(in srgb, var(--accent-ink) 35%, transparent);
	}
	.tip {
		position: absolute;
		top: 0;
		transform: translate(-50%, calc(-100% - 6px));
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 4px;
		background: var(--surface);
		box-shadow: 0 2px 8px rgb(0 0 0 / 0.08);
		font-size: var(--fs-sm);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		pointer-events: none;
		z-index: 2;
	}
	.muted {
		color: var(--muted);
	}
	.hint {
		margin: -1.1rem 0 1.5rem;
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>

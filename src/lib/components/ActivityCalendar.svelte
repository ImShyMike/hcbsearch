<script lang="ts">
	// A year of days, one square each, darker the more transactions it had. Weeks run left to right, Sunday on top.
	// With money, a day is green when more came in than went out and red the other way, darker the bigger the difference.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { saveChartWidth, type View } from '#lib/view.ts';
	import { count, money, signedMoney } from '#lib/format.ts';
	import type { Day } from '#lib/server/viz.ts';

	let {
		days,
		end,
		href,
		start = null,
		money: byMoney = false
	}: { days: Day[]; end: string; start?: string | null; href?: (date: string) => string; money?: boolean } = $props();

	const DAY = 86_400_000;
	const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
	const endAt = $derived(Date.parse(`${end}T00:00:00Z`));
	// With a start, the grid is that calendar year, Jan 1 to Dec 31. Without one, the last 53 weeks.
	const firstAt = $derived(start ? Date.parse(`${start}T00:00:00Z`) : null);
	const lastAt = $derived(start ? Date.parse(`${start.slice(0, 4)}-12-31T00:00:00Z`) : endAt);
	// The Sunday that starts the first column.
	const startAt = $derived(firstAt !== null ? firstAt - new Date(firstAt).getUTCDay() * DAY : endAt - (52 * 7 + new Date(endAt).getUTCDay()) * DAY);
	const WEEKS = $derived(Math.floor((lastAt - startAt) / DAY / 7) + 1);
	const period = $derived(start ? `in ${start.slice(0, 4)}` : 'in the last year');
	const LEFT = 30;
	const TOP = 16;
	// The squares grow to fill the page, and past their smallest the year scrolls sideways.
	// The server draws at the width charts had last time, so nothing resizes on load.
	let room = $state((page.data.view as View | undefined)?.chartWidth ?? 0);
	$effect(() => {
		if (room > 0) saveChartWidth(room);
	});
	const STEP = $derived(room ? Math.max(12, Math.min(20, Math.floor((room - LEFT) / WEEKS))) : 20);
	const CELL = $derived(STEP - 3);
	const width = $derived(LEFT + WEEKS * STEP);
	const height = $derived(TOP + 7 * STEP);


	// Only the days drawn: the grid starts on a Sunday, so the oldest few days the server sent may be left off.
	const shown = $derived(days.filter((d) => d.date >= iso(startAt)));
	const byDate = $derived(new Map(shown.map((d) => [d.date, d])));
	const cells = $derived(
		Array.from({ length: WEEKS * 7 }, (_, i) => {
			const at = startAt + i * DAY;
			return { i, week: Math.floor(i / 7), weekday: i % 7, date: iso(at), off: at > endAt || (firstAt !== null && at < firstAt) };
		})
	);

	// Four shades, split where a quarter, half and three quarters of the busy days fall, so a few huge days
	// don't leave the rest of the year pale.
	const net = (d: Day) => d.inflow - d.outflow;
	const size = (d: Day) => (byMoney ? Math.abs(net(d)) : d.count);
	const cuts = $derived.by(() => {
		const counts = shown
			.map(size)
			.filter((n) => n > 0)
			.sort((a, b) => a - b);
		const at = (q: number) => counts[Math.min(counts.length - 1, Math.floor(q * counts.length))] ?? 0;
		return [at(0.25), at(0.5), at(0.75)];
	});
	const level = (n: number) => (n === 0 ? 0 : n <= cuts[0] ? 1 : n <= cuts[1] ? 2 : n <= cuts[2] ? 3 : 4);

	const shade = (d: Day | undefined) => {
		if (!d) return 'l0';
		const l = level(size(d));
		if (!byMoney || l === 0) return `l${l}`;
		return `${net(d) > 0 ? 'in' : 'out'}${l}`;
	};

	const total = $derived(shown.reduce((n, d) => n + d.count, 0));
	const totalIn = $derived(shown.reduce((n, d) => n + d.inflow, 0));
	const totalOut = $derived(shown.reduce((n, d) => n + d.outflow, 0));
	const busiest = $derived(shown.reduce<Day | null>((b, d) => (!b || d.count > b.count ? d : b), null));

	const monthShort = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
	const dayLong = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
	const dayFmt = (date: string) => dayLong.format(new Date(`${date}T00:00:00Z`));

	// A month's name over the week its 1st is in. The first column gets its month too, when there's room.
	const months = $derived.by(() => {
		const out: { week: number; label: string }[] = [];
		for (const c of cells) {
			if (c.date.endsWith('-01') && !c.off) out.push({ week: c.week, label: monthShort.format(new Date(`${c.date}T00:00:00Z`)) });
		}
		if (!out.length || out[0].week >= 3) out.unshift({ week: 0, label: monthShort.format(new Date(startAt)) });
		return out;
	});

	let active = $state<number | null>(null);
	const tip = $derived(active === null ? null : cells[active]);
	const tipDay = $derived(tip ? byDate.get(tip.date) : undefined);

	// The tooltip lives outside the scrolling box, so it can't be cut off: place it over the day's square.
	let box = $state<HTMLDivElement>();
	let plot = $state<HTMLDivElement>();
	const at = $derived.by(() => {
		if (!tip || !box || !plot) return null;
		const b = box.getBoundingClientRect();
		const p = plot.getBoundingClientRect();
		const x = p.left - b.left + LEFT + tip.week * STEP + CELL / 2;
		return { x: Math.min(Math.max(x, 90), b.width - 90), y: p.top - b.top + TOP + tip.weekday * STEP };
	});

	function cellAt(e: PointerEvent) {
		const box = (e.currentTarget as SVGElement).getBoundingClientRect();
		const x = ((e.clientX - box.left) / box.width) * width - LEFT;
		const y = ((e.clientY - box.top) / box.height) * height - TOP;
		const week = Math.floor(x / STEP);
		const weekday = Math.floor(y / STEP);
		if (week < 0 || week >= WEEKS || weekday < 0 || weekday > 6) return null;
		const c = cells[week * 7 + weekday];
		return c.off ? null : c.i;
	}

	function open(i: number | null) {
		if (i === null || !href || !byDate.has(cells[i].date)) return;
		goto(href(cells[i].date));
	}

	// Arrows walk the days, Enter opens one.
	function onkeydown(e: KeyboardEvent) {
		const move = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
		if (move !== undefined) {
			e.preventDefault();
			const first = cells.findIndex((c) => !c.off);
			const last = cells.findLastIndex((c) => !c.off);
			active = Math.max(first, Math.min(last, (active ?? last) + move));
		} else if (e.key === 'Enter') open(active);
		else if (e.key === 'Escape') active = null;
	}
</script>

<div class="calendar" bind:this={box}>
	<div class="head">
		{#if byMoney}
			<p class="muted">{money(totalIn)} in and {money(totalOut)} out {period}.</p>
			<div class="legend" aria-hidden="true">
				More out
				{#each [4, 3, 2, 1] as l (l)}<i class="out{l}"></i>{/each}<i class="l0"></i>{#each [1, 2, 3, 4] as l (l)}<i class="in{l}"></i>{/each}
				More in
			</div>
		{:else}
			<p class="muted">
				{count(total)} transactions {period}{#if busiest}, the most on {dayFmt(busiest.date)} ({count(busiest.count)}){/if}.
			</p>
			<div class="legend" aria-hidden="true">
				Less
				{#each [0, 1, 2, 3, 4] as l (l)}<i class="l{l}"></i>{/each}
				More
			</div>
		{/if}
	</div>
	<div class="scroll" bind:clientWidth={room}>
		<div class="plot" style:width="{width}px" bind:this={plot}>
			<!-- The picture is one focusable stop: arrows read the days out through the tooltip. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<svg
				{width}
				{height}
				viewBox="0 0 {width} {height}"
				role="img"
				aria-label="{byMoney ? 'Money in and out' : 'Transactions'} per day {period}. Use the arrow keys to read each day."
				tabindex="0"
				class:linked={!!href}
				onpointermove={(e) => (active = cellAt(e))}
				onpointerleave={() => (active = null)}
				onclick={(e) => open(cellAt(e as unknown as PointerEvent))}
				{onkeydown}
				onblur={() => (active = null)}
			>
				{#each months as m (m.week)}
					<text x={LEFT + m.week * STEP} y={10} class="axis">{m.label}</text>
				{/each}
				{#each [['Mon', 1], ['Wed', 3], ['Fri', 5]] as [label, row] (label)}
					<text x={0} y={TOP + (row as number) * STEP + CELL - 1} class="axis">{label}</text>
				{/each}
				{#each cells as c (c.i)}
					{#if !c.off}
						<rect
							x={LEFT + c.week * STEP}
							y={TOP + c.weekday * STEP}
							width={CELL}
							height={CELL}
							rx="2"
							class={shade(byDate.get(c.date))}
							class:on={active === c.i}
						/>
					{/if}
				{/each}
			</svg>
		</div>
	</div>
	{#if tip && at}
		<div class="tip" style:left="{at.x}px" style:top="{at.y}px" aria-live="polite">
			{#if byMoney && tipDay}
				<strong>{signedMoney(net(tipDay))} net</strong>
			{:else}
				<strong>{tipDay ? `${count(tipDay.count)} transaction${tipDay.count === 1 ? '' : 's'}` : 'No transactions'}</strong>
			{/if}
			<span class="muted">{dayFmt(tip.date)}</span>
			{#if tipDay?.inflow}<span>{money(tipDay.inflow)} in</span>{/if}
			{#if tipDay?.outflow}<span>{money(-tipDay.outflow)} out</span>{/if}
		</div>
	{/if}
</div>

<style>
	.calendar {
		position: relative;
		margin-bottom: 1.5rem;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.25rem 1rem;
		margin-bottom: 0.5rem;
	}
	.head p {
		margin: 0;
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 3px;
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.legend i {
		width: 11px;
		height: 11px;
		border-radius: 2px;
	}
	.legend i:first-of-type {
		margin-left: 0.3rem;
	}
	.legend i:last-of-type {
		margin-right: 0.3rem;
	}
	.scroll {
		overflow-x: auto;
	}
	.plot {
		position: relative;
	}
	svg {
		display: block;
		outline: none;
	}
	svg:focus-visible {
		outline: 2px solid var(--accent-ink);
		outline-offset: 4px;
		border-radius: 2px;
	}
	.linked {
		cursor: pointer;
	}
	.axis {
		fill: var(--muted);
		font-size: 10px;
	}
	.l0 {
		fill: var(--heat-0);
		background: var(--heat-0);
	}
	.l1 {
		fill: var(--heat-1);
		background: var(--heat-1);
	}
	.l2 {
		fill: var(--heat-2);
		background: var(--heat-2);
	}
	.l3 {
		fill: var(--heat-3);
		background: var(--heat-3);
	}
	.l4 {
		fill: var(--heat-4);
		background: var(--heat-4);
	}
	/* The site's green and red, mixed into the empty-day gray. */
	.in1 {
		fill: color-mix(in oklab, var(--green) 30%, var(--heat-0));
		background: color-mix(in oklab, var(--green) 30%, var(--heat-0));
	}
	.in2 {
		fill: color-mix(in oklab, var(--green) 55%, var(--heat-0));
		background: color-mix(in oklab, var(--green) 55%, var(--heat-0));
	}
	.in3 {
		fill: color-mix(in oklab, var(--green) 80%, var(--heat-0));
		background: color-mix(in oklab, var(--green) 80%, var(--heat-0));
	}
	.in4 {
		fill: var(--green);
		background: var(--green);
	}
	.out1 {
		fill: color-mix(in oklab, var(--red) 30%, var(--heat-0));
		background: color-mix(in oklab, var(--red) 30%, var(--heat-0));
	}
	.out2 {
		fill: color-mix(in oklab, var(--red) 55%, var(--heat-0));
		background: color-mix(in oklab, var(--red) 55%, var(--heat-0));
	}
	.out3 {
		fill: color-mix(in oklab, var(--red) 80%, var(--heat-0));
		background: color-mix(in oklab, var(--red) 80%, var(--heat-0));
	}
	.out4 {
		fill: var(--red);
		background: var(--red);
	}
	rect.on {
		stroke: var(--text);
		stroke-width: 1.5;
	}
	.tip {
		position: absolute;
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
</style>

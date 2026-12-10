<script lang="ts">
	// Money per month: a balance line when the months carry one, and bars for money in (up) and out (down).
	// The part of money in from monthly donations sits at the bottom of each in bar.
	// Short histories come by week instead of by month.
	// With nothing coming in, the out bars stand up from the baseline on their own.
	import { page } from '$app/state';
	import { money } from '#lib/format.ts';
	import type { Month, Unit } from '#lib/months.ts';
	import { saveChartWidth, type View } from '#lib/view.ts';

	let {
		months,
		href,
		outLabel = 'Money out',
		inLabel = 'Money in',
		recurringLabel = 'Monthly donations',
		unit = 'month'
	}: {
		months: Month[];
		href?: (month: string) => string;
		outLabel?: string;
		inLabel?: string;
		recurringLabel?: string;
		unit?: Unit;
	} = $props();

	const BAL_H = 96;
	const BAR_H = 84;
	const GAP = 22;
	const PAD = 14; // room for the value label at the top of each panel

	// The server draws at the width the chart had last time, so it doesn't pop in on load.
	let width = $state((page.data.view as View | undefined)?.chartWidth ?? 0);
	$effect(() => {
		if (width > 0) saveChartWidth(width);
	});
	let hover = $state<number | null>(null);
	let touch = false;

	const hasBalance = $derived(months.some((m) => m.balance !== undefined));
	const hasIn = $derived(months.some((m) => m.inflow > 0));
	const hasRecurring = $derived(months.some((m) => (m.recurring ?? 0) > 0));
	const top = $derived(hasBalance ? BAL_H + GAP : 0);
	// The year labels go under the out bars' size label when the bars hang below the baseline.
	const yearY = $derived(top + BAR_H + (hasIn ? 30 : 15));
	const height = $derived(yearY + 5);
	const band = $derived(width / Math.max(1, months.length));
	const gap = $derived(band >= 6 ? 2 : band >= 3 ? 1 : 0);
	const bw = $derived(Math.max(1, band - gap));
	const cx = (i: number) => i * band + band / 2;

	// Balance panel
	const balances = $derived(months.map((m) => m.balance ?? 0));
	const balMax = $derived(Math.max(0, ...balances));
	const balMin = $derived(Math.min(0, ...balances));
	const by = (v: number) => PAD + (BAL_H - PAD) * (1 - (v - balMin) / (balMax - balMin || 1));
	const line = $derived(balances.map((v, i) => `${i ? 'L' : 'M'}${cx(i).toFixed(1)},${by(v).toFixed(1)}`).join(''));
	const area = $derived(
		months.length ? `${line}L${cx(months.length - 1).toFixed(1)},${by(0)}L${cx(0).toFixed(1)},${by(0)}Z` : ''
	);

	// Bars panel: one scale for both directions, so a tall bar up and a tall bar down mean the same money.
	const inMax = $derived(Math.max(0, ...months.map((m) => m.inflow)));
	const outMax = $derived(Math.max(0, ...months.map((m) => m.outflow)));
	const scale = $derived((BAR_H - PAD) / (hasIn ? inMax + outMax || 1 : outMax || 1));
	const zero = $derived(hasIn ? top + PAD + inMax * scale : top + BAR_H);

	const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
	const monthShort = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
	const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
	const monthLabel = (m: string) =>
		unit === 'week' ? `Week of ${dayFmt.format(new Date(`${m}T00:00:00Z`))}` : monthFmt.format(new Date(`${m}-01T00:00:00Z`));

	// By week: a tick on the first week of each month, with the year on the first one and on Januaries.
	function weekTicks() {
		const out: { i: number; label: string }[] = [];
		months.forEach((m, i) => {
			const month = m.month.slice(0, 7);
			if (i > 0 && month === months[i - 1].month.slice(0, 7)) return;
			const day = new Date(`${m.month}T00:00:00Z`);
			const label = !out.length || month.endsWith('-01') ? monthFmt.format(day) : monthShort.format(day);
			const prev = out[out.length - 1];
			if (prev && (i - prev.i) * band < (prev.label.length > 3 ? 56 : 34)) return;
			out.push({ i, label });
		});
		return out;
	}

	// Axis ticks, minus any that would run off the right edge (about 6.5px a character at 11px).
	const ticks = $derived((unit === 'week' ? weekTicks() : yearTicks()).filter((t) => t.i * band + t.label.length * 6.5 <= width));

	// By month: year ticks on each January, dropped when they'd crowd the one before.
	function yearTicks() {
		const out: { i: number; label: string }[] = [];
		months.forEach((m, i) => {
			if (!m.month.endsWith('-01')) return;
			if (out.length && (i - out[out.length - 1].i) * band < 34) return;
			out.push({ i, label: m.month.slice(0, 4) });
		});
		// The first month's year too, when there's room before the first January.
		if (months.length && !months[0].month.endsWith('-01') && (!out.length || out[0].i * band >= 56)) {
			out.unshift({ i: 0, label: months[0].month.slice(0, 4) });
		}
		return out;
	}

	// $1.2k, $34k, $5.6M: the axis only needs a sense of size.
	function short(cents: number) {
		const d = Math.abs(cents) / 100;
		const [n, unit] = d >= 1e6 ? [d / 1e6, 'M'] : d >= 1e3 ? [d / 1e3, 'k'] : [d, ''];
		const s = n >= 10 || !unit ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, '');
		return `${cents < 0 ? '-' : ''}$${s}${unit}`;
	}

	const tip = $derived(hover === null ? null : months[hover]);
	const tipLeft = $derived(hover === null ? 0 : Math.min(Math.max(cx(hover), 80), Math.max(80, width - 80)));

	function point(e: PointerEvent) {
		touch = e.pointerType === 'touch';
		if (touch) return; // taps go through onclick
		const x = e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left;
		const i = Math.floor(x / band);
		const y = e.clientY - (e.currentTarget as HTMLElement).getBoundingClientRect().top;
		hover = i >= 0 && i < months.length && y <= top + BAR_H ? i : null;
	}

	function onclick(e: MouseEvent, i: number) {
		// On a touch screen the first tap shows the month, the second opens it.
		if (touch && hover !== i) {
			e.preventDefault();
			hover = i;
		}
	}
</script>

{#if hasBalance || hasIn}
	<div class="legend" aria-hidden="true">
		{#if hasBalance}<span><i class="key line"></i>Balance</span>{/if}
		{#if hasIn}<span><i class="key in"></i>{inLabel}</span>{/if}
		{#if hasRecurring}<span><i class="key rec"></i>{recurringLabel}</span>{/if}
		<span><i class="key out"></i>{outLabel}</span>
	</div>
{/if}

<div class="chart" bind:clientWidth={width} onpointermove={point} onpointerdown={point} onpointerleave={(e) => e.pointerType !== 'touch' && (hover = null)} role="presentation">
	<svg {width} {height} aria-hidden="true">
		{#if width > 0 && months.length}
			{#if hover !== null}
				<rect class="col" x={hover * band} y="0" width={band} height={top + BAR_H} />
			{/if}

			{#if hasBalance}
				<line class="grid" x1="0" x2={width} y1={by(balMax)} y2={by(balMax)} />
				<!-- Named, with its top and zero marked, so the panel reads as its own chart. -->
				<text class="tick" x="0" y={by(balMax) - 4}><tspan class="panel">Balance</tspan> {short(balMax)}</text>
				<line class="base" x1="0" x2={width} y1={by(0)} y2={by(0)} />
				<text class="tick" x="0" y={by(0) + 12}>$0</text>
				<path class="area" d={area} />
				<path class="balance" d={line} />
				{#if hover !== null}
					<circle class="dot" cx={cx(hover)} cy={by(balances[hover])} r="4" />
				{/if}
			{/if}

			<line class="grid" x1="0" x2={width} y1={zero - (hasIn ? inMax : outMax) * scale} y2={zero - (hasIn ? inMax : outMax) * scale} />
			<text class="tick" x="0" y={zero - (hasIn ? inMax : outMax) * scale - 4}>{short(hasIn ? inMax : outMax)}</text>
			{#each months as m, i (m.month)}
				{#if hasIn && m.inflow > 0}
					{@const rec = Math.min(m.recurring ?? 0, m.inflow) * scale}
					{#if !rec || m.inflow * scale - rec >= 2}
						<rect class="in" x={i * band + gap / 2} y={zero - m.inflow * scale} width={bw} height={Math.max(1, m.inflow * scale - (rec ? rec + 1 : 0))} rx={Math.min(2, bw / 2)} />
					{/if}
					{#if rec > 0}
						<rect class="rec" x={i * band + gap / 2} y={zero - rec} width={bw} height={rec} />
					{/if}
				{/if}
				{#if m.outflow > 0}
					{#if hasIn}
						<rect class="out" x={i * band + gap / 2} y={zero} width={bw} height={Math.max(1, m.outflow * scale)} rx={Math.min(2, bw / 2)} />
					{:else}
						<rect class="out" x={i * band + gap / 2} y={zero - m.outflow * scale} width={bw} height={Math.max(1, m.outflow * scale)} rx={Math.min(2, bw / 2)} />
					{/if}
				{/if}
			{/each}
			{#if hasIn}
				<text class="tick" x="0" y={zero + outMax * scale + 12}>{short(outMax)}</text>
			{/if}
			<line class="base" x1="0" x2={width} y1={zero} y2={zero} />

			{#each ticks as t (t.i)}
				<text class="tick year" x={t.i * band} y={yearY}>{t.label}</text>
			{/each}

			<g>
				{#each months as m, i (m.month)}
					{#if href}
						<!-- SvelteKit's viewport preload breaks on SVG links (it reads .href as a string), so these preload on hover. -->
						<a href={href(m.month)} data-sveltekit-preload-code="hover" tabindex="-1" aria-label={monthLabel(m.month)} onclick={(e) => onclick(e, i)}>
							<rect class="hit" x={i * band} y="0" width={band} height={top + BAR_H} />
						</a>
					{/if}
				{/each}
			</g>
		{/if}
	</svg>

	{#if tip}
		<div class="tip" style="left: {tipLeft}px">
			<strong>{monthLabel(tip.month)}</strong>
			{#if hasIn}<span><i class="key in"></i>{inLabel} {money(tip.inflow)}</span>{/if}
			{#if hasRecurring}<span><i class="key rec"></i>{recurringLabel} {money(tip.recurring ?? 0)}</span>{/if}
			<span><i class="key out"></i>{outLabel} {money(tip.outflow)}</span>
			{#if tip.balance !== undefined}<span><i class="key line"></i>Balance {money(tip.balance)}</span>{/if}
		</div>
	{/if}
</div>

<div class="sr-only">
	<table>
		<thead>
			<tr>
				<th>{unit === 'week' ? 'Week' : 'Month'}</th>
				{#if hasIn}<th>{inLabel}</th>{/if}
				{#if hasRecurring}<th>{recurringLabel}</th>{/if}
				<th>{outLabel}</th>
				{#if hasBalance}<th>Balance at the end</th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each months as m (m.month)}
				{#if m.inflow || m.outflow}
					<tr>
						<td>{monthLabel(m.month)}</td>
						{#if hasIn}<td>{money(m.inflow)}</td>{/if}
						{#if hasRecurring}<td>{money(m.recurring ?? 0)}</td>{/if}
						<td>{money(m.outflow)}</td>
						{#if hasBalance}<td>{money(m.balance ?? 0)}</td>{/if}
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</div>

<style>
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
		/* The chart keeps its colors in forced colors mode, so the swatches that name them do too. */
		forced-color-adjust: none;
	}
	.key.in {
		background: var(--accent-ink);
	}
	.key.rec {
		background: var(--chart-recurring);
	}
	.key.out {
		background: var(--chart-out);
	}
	.key.line {
		height: 2px;
		border-radius: 1px;
		background: var(--accent-ink);
	}
	.chart {
		position: relative;
		user-select: none;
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
	.panel {
		fill: var(--text);
		font-weight: 600;
	}
	.area {
		fill: color-mix(in srgb, var(--accent) 28%, transparent);
	}
	.balance {
		fill: none;
		stroke: var(--accent-ink);
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.dot {
		fill: var(--accent-ink);
		stroke: var(--surface);
		stroke-width: 2;
	}
	rect.in {
		fill: var(--accent-ink);
	}
	rect.rec {
		fill: var(--chart-recurring);
	}
	rect.out {
		fill: var(--chart-out);
	}
	.hit {
		fill: transparent;
	}
	a:has(.hit) {
		cursor: pointer;
		outline: none;
		-webkit-tap-highlight-color: transparent;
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
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>

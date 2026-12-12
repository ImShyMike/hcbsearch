<script lang="ts">
	// How many of something each month, as bars. A part of each bar (new people among everyone active) can sit
	// at its bottom in the darker color. Hovering a month shows its numbers and the running total.
	import { page } from '$app/state';
	import { count, money } from '#lib/format.ts';
	import type { CountMonth } from '#lib/server/stats.ts';
	import { saveChartWidth, type View } from '#lib/view.ts';

	let {
		months,
		label,
		partLabel,
		restLabel,
		total
	}: {
		months: CountMonth[];
		/** What a bar counts, as the hover says it: "New organizations". */
		label: string;
		/** The part at the bottom of each bar, when there is one: "First time". */
		partLabel?: string;
		/** The rest of each bar, beside the part: "Returning". */
		restLabel?: string;
		/** Say how many there are up to each month, as the hover's last line. */
		total?: string;
	} = $props();

	const BAR_H = 120;
	const PAD = 14; // room for the top value

	let width = $state((page.data.view as View | undefined)?.chartWidth ?? 0);
	$effect(() => {
		if (width > 0) saveChartWidth(width);
	});
	let hover = $state<number | null>(null);

	const hasPart = $derived(months.some((m) => m.part !== undefined));
	const max = $derived(Math.max(1, ...months.map((m) => m.n)));
	const band = $derived(width / Math.max(1, months.length));
	const gap = $derived(band >= 6 ? 2 : band >= 3 ? 1 : 0);
	const bw = $derived(Math.max(1, band - gap));
	const y = (n: number) => PAD + (BAR_H - PAD) * (1 - n / max);
	const yearY = BAR_H + 15;
	// With a part, the part is what's new each month (first-time people), so only it adds up.
	const running = $derived(months.reduce<number[]>((acc, m) => [...acc, (acc.at(-1) ?? 0) + (hasPart ? (m.part ?? 0) : m.n)], []));

	const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
	const monthLabel = (m: string) => monthFmt.format(new Date(`${m}-01T00:00:00Z`));
	// The current month is still going, so its bar is a partial one.
	const thisMonth = new Date().toISOString().slice(0, 7);

	// Year ticks on each January, dropped when they'd crowd the one before or run off the right edge.
	const ticks = $derived.by(() => {
		const out: { i: number; label: string }[] = [];
		months.forEach((m, i) => {
			if (!m.month.endsWith('-01') && i > 0) return;
			if (out.length && (i - out[out.length - 1].i) * band < 34) return;
			out.push({ i, label: m.month.slice(0, 4) });
		});
		if (out.length > 1 && !months[0].month.endsWith('-01') && (out[1].i - out[0].i) * band < 34) out.shift();
		return out.filter((t) => t.i * band + 28 <= width);
	});

	const tip = $derived(hover === null ? null : months[hover]);
	const tipLeft = $derived(hover === null ? 0 : Math.min(Math.max((hover + 0.5) * band, 90), Math.max(90, width - 90)));

	function point(e: PointerEvent) {
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const i = Math.floor((e.clientX - box.left) / band);
		hover = i >= 0 && i < months.length && e.clientY - box.top <= BAR_H ? i : null;
	}
</script>

{#if hasPart}
	<div class="legend" aria-hidden="true">
		<span><i class="key part"></i>{partLabel}</span>
		<span><i class="key rest"></i>{restLabel}</span>
	</div>
{/if}

<div class="chart" bind:clientWidth={width} onpointermove={point} onpointerdown={point} onpointerleave={() => (hover = null)} role="presentation">
	<svg {width} height={yearY + 5} aria-hidden="true">
		{#if width > 0 && months.length}
			{#if hover !== null}
				<rect class="col" x={hover * band} y="0" width={band} height={BAR_H} />
			{/if}
			<line class="grid" x1="0" x2={width} y1={y(max)} y2={y(max)} />
			<text class="tick" x="0" y={y(max) - 4}>{count(max)}</text>
			{#each months as m, i (m.month)}
				{#if m.n > 0}
					{@const part = hasPart ? Math.min(m.part ?? 0, m.n) : m.n}
					{@const partH = (part / max) * (BAR_H - PAD)}
					{#if part < m.n}
						<rect class="rest" x={i * band + gap / 2} y={y(m.n)} width={bw} height={Math.max(1, ((m.n - part) / max) * (BAR_H - PAD) - (partH ? 1 : 0))} rx={Math.min(2, bw / 2)} />
					{/if}
					{#if part > 0}
						<rect class="part" x={i * band + gap / 2} y={BAR_H - partH} width={bw} height={Math.max(1, partH)} rx={part === m.n ? Math.min(2, bw / 2) : 0} />
					{/if}
				{/if}
			{/each}
			<line class="base" x1="0" x2={width} y1={BAR_H} y2={BAR_H} />
			{#each ticks as t (t.i)}
				<text class="tick" x={t.i * band} y={yearY}>{t.label}</text>
			{/each}
		{/if}
	</svg>

	{#if tip && hover !== null}
		<div class="tip" style="left: {tipLeft}px">
			<strong>{monthLabel(tip.month)}{tip.month === thisMonth ? ' so far' : ''}</strong>
			<span>{label}: {count(tip.n)}</span>
			{#if hasPart}
				<span><i class="key part"></i>{partLabel}: {count(tip.part ?? 0)}</span>
				<span><i class="key rest"></i>{restLabel}: {count(tip.n - (tip.part ?? 0))}</span>
			{/if}
			{#if tip.cents !== undefined}<span>Worth {money(tip.cents)}</span>{/if}
			{#if total}<span class="muted">{count(running[hover])} {total}</span>{/if}
		</div>
	{/if}
</div>

<div class="sr-only">
	<table>
		<thead>
			<tr>
				<th>Month</th>
				<th>{label}</th>
				{#if hasPart}<th>{partLabel}</th>{/if}
				{#if months.some((m) => m.cents !== undefined)}<th>Worth</th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each months as m (m.month)}
				{#if m.n}
					<tr>
						<td>{monthLabel(m.month)}</td>
						<td>{count(m.n)}</td>
						{#if hasPart}<td>{count(m.part ?? 0)}</td>{/if}
						{#if m.cents !== undefined}<td>{money(m.cents)}</td>{/if}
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
	rect.part {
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
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>

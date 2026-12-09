<script lang="ts">
	// The hover card for times: how long ago, then the moment in UTC and in the viewer's time zone.
	// One per page, in the layout; times open it through hoverTime (#lib/timecard.svelte.ts).
	import { clockNow } from '#lib/clock.ts';
	import { hideTimeCard, timeCard } from '#lib/timecard.svelte.ts';

	let card = $state<HTMLDivElement>();
	let now = $state(clockNow());

	const SECOND = 1000;
	const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
		['year', 365 * 86_400_000],
		['month', 30 * 86_400_000],
		['day', 86_400_000],
		['hour', 3_600_000],
		['minute', 60_000],
		['second', SECOND]
	];
	const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
	function ago(ms: number) {
		const diff = ms - now;
		const [unit, size] = UNITS.find(([, size]) => Math.abs(diff) >= size) ?? UNITS[UNITS.length - 1];
		return relative.format(Math.round(diff / size), unit);
	}

	const dateFmt = (timeZone?: string) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone });
	const timeFmt = (timeZone?: string) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone });
	const zoneName = (d: Date) =>
		new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? 'Local';

	const rows = $derived.by(() => {
		if (timeCard.at === null) return [];
		const d = new Date(timeCard.at);
		const utc = { label: 'UTC', date: dateFmt('UTC').format(d), time: timeFmt('UTC').format(d) };
		const local = { label: zoneName(d), date: dateFmt().format(d), time: timeFmt().format(d) };
		// No second row when the viewer is on UTC already.
		return local.date === utc.date && local.time === utc.time ? [utc] : [utc, local];
	});

	// Below the time, or above it when there's no room, and never past the window's sides.
	function place() {
		const anchor = timeCard.anchor;
		if (!card || !anchor) return;
		const a = anchor.getBoundingClientRect();
		const c = card.getBoundingClientRect();
		const gap = 6;
		const below = a.bottom + gap + c.height <= window.innerHeight || a.top - gap - c.height < 0;
		card.style.top = `${below ? a.bottom + gap : a.top - gap - c.height}px`;
		card.style.left = `${Math.max(8, Math.min(a.left, window.innerWidth - c.width - 8))}px`;
	}

	$effect(() => {
		if (!card) return;
		if (timeCard.at === null) {
			if (card.matches(':popover-open')) card.hidePopover();
			return;
		}
		now = clockNow();
		if (!card.matches(':popover-open')) card.showPopover();
		place();
		const tick = setInterval(() => (now = clockNow()), SECOND);
		return () => clearInterval(tick);
	});

	// The card stays put while the page moves, so it goes away instead.
	$effect(() => {
		const close = () => {
			if (timeCard.at !== null) hideTimeCard();
		};
		window.addEventListener('scroll', close, { capture: true, passive: true });
		window.addEventListener('resize', close, { passive: true });
		return () => {
			window.removeEventListener('scroll', close, { capture: true });
			window.removeEventListener('resize', close);
		};
	});
</script>

<div class="timecard" popover="manual" bind:this={card} role="tooltip">
	{#if timeCard.at !== null}
		<p class="ago">{ago(timeCard.at)}</p>
		<table>
			<tbody>
				{#each rows as r (r.label)}
					<tr>
						<th scope="row">{r.label}</th>
						<td>{r.date}</td>
						<td class="time">{r.time}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</div>

<style>
	.timecard {
		position: fixed;
		inset: auto;
		margin: 0;
		padding: 0.45rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-xs);
		font-variant-numeric: tabular-nums;
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.12);
		pointer-events: none;
	}
	.ago {
		margin: 0 0 0.3rem;
		font-weight: 600;
	}
	table {
		border-collapse: collapse;
	}
	th,
	td {
		border: 0;
	}
	th {
		padding: 0.1rem 0.8rem 0.1rem 0;
		color: var(--muted);
		font-weight: 400;
		text-align: left;
	}
	td {
		padding: 0.1rem 0;
		white-space: nowrap;
	}
	td.time {
		padding-left: 0.8rem;
		text-align: right;
	}
</style>

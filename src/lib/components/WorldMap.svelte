<script lang="ts">
	// Organizations per country, darker the more there are. Places too small to draw get a dot.
	import { goto } from '$app/navigation';
	import { count, money } from '#lib/format.ts';
	import world from '#lib/data/world.json';
	import type { CountryRow } from '#lib/server/viz.ts';

	let { rows, href }: { rows: CountryRow[]; href?: (row: CountryRow) => string } = $props();

	const byCode = $derived(new Map(rows.map((r) => [r.code, r])));
	const shapes = new Set(world.countries.map((c) => c.code));
	const points: Record<string, number[]> = world.points;
	const dots = $derived(rows.filter((r) => !shapes.has(r.code) && points[r.code]));

	// Fixed steps, so the legend can say what each shade means.
	const STEPS = [
		{ min: 1, label: '1' },
		{ min: 2, label: '2–9' },
		{ min: 10, label: '10–99' },
		{ min: 100, label: '100+' }
	];
	const level = (n: number) => STEPS.findLastIndex((s) => n >= s.min) + 1;

	let active = $state<string | null>(null);
	const tip = $derived(active ? (byCode.get(active) ?? null) : null);
	let at = $state({ x: 0, y: 0 });
	let box = $state<HTMLDivElement>();
	function hover(e: PointerEvent, code: string | null) {
		active = code && byCode.has(code) ? code : null;
		const b = box!.getBoundingClientRect();
		at = { x: Math.min(Math.max(e.clientX - b.left, 90), b.width - 90), y: e.clientY - b.top };
	}
	function open(code: string | null) {
		const r = code ? byCode.get(code) : null;
		if (r && href) goto(href(r));
	}
</script>

<div class="map" bind:this={box}>
	<div class="legend" aria-hidden="true">
		Organizations
		{#each STEPS as s, i (s.label)}<span><i class="l{i + 1}"></i>{s.label}</span>{/each}
	</div>
	<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
	<svg viewBox="0 0 {world.width} {world.height}" aria-hidden="true" onpointerleave={() => (active = null)}>
		{#each world.countries as c, i (i)}
			{@const r = c.code ? byCode.get(c.code) : undefined}
			<path
				d={c.d}
				class="l{r ? level(r.orgs) : 0}"
				class:on={!!r && active === c.code}
				class:linked={!!r && !!href}
				onpointermove={(e) => hover(e, c.code)}
				onclick={() => open(c.code)}
			/>
		{/each}
		{#each dots as r (r.code)}
			<circle
				cx={points[r.code][0]}
				cy={points[r.code][1]}
				r="4"
				class="dot l{level(r.orgs)}"
				class:on={active === r.code}
				class:linked={!!href}
				onpointermove={(e) => hover(e, r.code)}
				onclick={() => open(r.code)}
			/>
		{/each}
	</svg>
	{#if tip}
		<div class="tip" style:left="{at.x}px" style:top="{at.y}px">
			<strong>{count(tip.orgs)} organization{tip.orgs === 1 ? '' : 's'}</strong>
			<span>{tip.name}</span>
			{#if tip.raised > 0}<span class="muted">{money(tip.raised)} raised</span>{/if}
		</div>
	{/if}
</div>
<table class="sr-only">
	<caption>Organizations per country</caption>
	<thead><tr><th>Country</th><th>Organizations</th><th>Raised</th></tr></thead>
	<tbody>
		{#each rows as r (r.code)}
			<tr><td>{r.name}</td><td>{count(r.orgs)}</td><td>{money(r.raised)}</td></tr>
		{/each}
	</tbody>
</table>

<style>
	.map {
		position: relative;
		margin-bottom: 1.5rem;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: center;
		gap: 0.3rem 0.8rem;
		margin-bottom: 0.5rem;
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.legend span {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}
	.legend i {
		width: 11px;
		height: 11px;
		border-radius: 2px;
	}
	svg {
		display: block;
		width: 100%;
		height: auto;
	}
	path {
		stroke: var(--bg);
		stroke-width: 0.6;
		stroke-linejoin: round;
	}
	.dot {
		stroke: var(--bg);
		stroke-width: 1.2;
	}
	.on {
		stroke: var(--text);
		stroke-width: 1.2;
	}
	.linked {
		cursor: pointer;
	}
	.l0 {
		fill: var(--heat-0);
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
	.tip {
		position: absolute;
		transform: translate(-50%, calc(-100% - 12px));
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

<script lang="ts">
	// Card spending by merchant: each merchant a box as big as its money, biggest top left.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { saveChartWidth, type View } from '#lib/view.ts';
	import { count, money } from '#lib/format.ts';
	import type { MerchantSpend } from '#lib/server/viz.ts';
	import { merchantIcon } from '#lib/merchant-icon.ts';

	let {
		merchants,
		rest,
		others,
		href
	}: { merchants: MerchantSpend[]; rest: number; others: number; href?: (name: string) => string } = $props();

	interface Item {
		name: string;
		spent: number;
		swipes: number;
	}
	interface Box extends Item {
		x: number;
		y: number;
		w: number;
		h: number;
	}

	// The long tail stays out of the boxes, or for big orgs it would fill most of them.
	const items = $derived<Item[]>(merchants);
	const total = $derived(items.reduce((n, i) => n + i.spent, 0) + rest);

	// The server draws at the width charts had last time, so nothing resizes on load.
	let room = $state((page.data.view as View | undefined)?.chartWidth ?? 0);
	$effect(() => {
		if (room > 0) saveChartWidth(room);
	});
	const width = $derived(room || 800);
	const height = $derived(width < 560 ? 260 : 340);

	// Squarified treemap (Bruls, Huizing and van Wijk): fill rows along the short side, and start a new row
	// once adding a box would make the row's boxes less square.
	function layout(list: Item[], x: number, y: number, w: number, h: number): Box[] {
		const sum = list.reduce((n, i) => n + i.spent, 0);
		if (!list.length || sum <= 0) return [];
		const scale = (w * h) / sum;
		const out: Box[] = [];
		let row: Item[] = [];
		let rest = [...list];
		const worst = (r: Item[], side: number) => {
			const areas = r.map((i) => i.spent * scale);
			const s = areas.reduce((a, b) => a + b, 0);
			return Math.max(...areas.map((a) => Math.max((side * side * a) / (s * s), (s * s) / (side * side * a))));
		};
		while (rest.length) {
			const side = Math.min(w, h);
			const next = rest[0];
			if (!row.length || worst([...row, next], side) <= worst(row, side)) {
				row.push(next);
				rest = rest.slice(1);
				if (rest.length) continue;
			}
			// Lay the row along the short side.
			const area = row.reduce((n, i) => n + i.spent * scale, 0);
			const thick = area / side;
			let at = 0;
			for (const i of row) {
				const len = (i.spent * scale) / thick;
				out.push(w >= h ? { ...i, x, y: y + at, w: thick, h: len } : { ...i, x: x + at, y, w: len, h: thick });
				at += len;
			}
			if (w >= h) {
				x += thick;
				w -= thick;
			} else {
				y += thick;
				h -= thick;
			}
			row = [];
		}
		return out;
	}

	const boxes = $derived(layout(items, 0, 0, width, height));

	let active = $state<string | null>(null);
	const tip = $derived(boxes.find((b) => b.name === active) ?? null);
	const link = (b: Item) => (href ? href(b.name) : null);
	const fits = (b: Box) => b.w > 76 && b.h > 38;
	// About 7.5px a character at 13px bold: names that won't fit end in an ellipsis.
	const clip = (s: string, w: number) => {
		const max = Math.floor((w - 16) / 7.5);
		return s.length > max ? `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…` : s;
	};
</script>

{#if boxes.length}
	<div class="treemap" bind:clientWidth={room}>
		<svg {width} {height} viewBox="0 0 {width} {height}" aria-hidden="true">
			{#each boxes as b (b.name)}
				<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
				<g
					class:on={active === b.name}
					class:linked={!!link(b)}
					onpointerenter={() => (active = b.name)}
					onpointerleave={() => (active = null)}
					onclick={() => {
						const to = link(b);
						if (to) goto(to);
					}}
				>
					<rect x={b.x + 1} y={b.y + 1} width={Math.max(0, b.w - 2)} height={Math.max(0, b.h - 2)} rx="3" />
					{#if fits(b)}
						{@const icon = merchantIcon(b.name)}
						{#if icon}<foreignObject x={b.x + 8} y={b.y + 8} width="15" height="15"
								><span class="icon" style:--src="url({icon})"></span></foreignObject
							>{/if}
						<text x={b.x + (icon ? 28 : 8)} y={b.y + 19} class="name">{clip(b.name, b.w - (icon ? 20 : 0))}</text>
						<text x={b.x + 8} y={b.y + 36} class="value">{money(b.spent)}</text>
					{/if}
				</g>
			{/each}
		</svg>
		{#if tip}
			<div class="tip" style:left="{Math.min(Math.max(tip.x + tip.w / 2, 100), width - 100)}px" style:top="{tip.y}px">
				<strong>{money(tip.spent)}</strong>
				<span>{tip.name}, {Math.round((tip.spent / total) * 100)}% of card spending</span>
				<span class="muted">{count(tip.swipes)} transaction{tip.swipes === 1 ? '' : 's'}</span>
			</div>
		{/if}
	</div>
	{#if others > 0}
		<p class="muted rest-note">{count(others)} other merchant{others === 1 ? '' : 's'} add up to {money(rest)}.</p>
	{/if}
	<div class="visually-hidden">
		<table>
			<caption>Card spending by merchant</caption>
			<thead><tr><th>Merchant</th><th>Spent</th><th>Transactions</th></tr></thead>
			<tbody>
				{#each items as i (i.name)}
					<tr><td>{i.name}</td><td>{money(i.spent)}</td><td>{count(i.swipes)}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style>
	.treemap {
		position: relative;
		margin-bottom: 1.5rem;
	}
	.rest-note {
		margin: -1rem 0 1.5rem;
		font-size: var(--fs-sm);
	}
	svg {
		display: block;
	}
	rect {
		fill: var(--heat-1);
		transition: fill 0.1s;
	}
	.on rect {
		fill: var(--heat-2);
	}
	.linked {
		cursor: pointer;
	}
	.icon {
		display: block;
		width: 15px;
		height: 15px;
		background: var(--text);
		mask: var(--src) center / contain no-repeat;
	}
	.name {
		fill: var(--text);
		font-size: 13px;
		font-weight: 600;
	}
	.value {
		fill: var(--muted);
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}
	.on .value {
		fill: var(--text);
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

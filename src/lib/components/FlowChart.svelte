<script lang="ts">
	// Where the money came from (left) and where it went (right), each kind of transaction a band as thick as its money.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { saveChartWidth, type View } from '#lib/view.ts';
	import { count, money, typeLabel } from '#lib/format.ts';
	import type { Flow } from '#lib/server/viz.ts';

	type Side = 'in' | 'out';
	let {
		inflows,
		outflows,
		center,
		href
	}: { inflows: Flow[]; outflows: Flow[]; center: string; href?: (type: string, side: Side) => string } = $props();

	const NAMES: Record<Side, Record<string, string>> = {
		in: {
			donation: 'Donations',
			invoice: 'Invoices',
			transfer: 'Transfers in',
			card_charge: 'Card refunds',
			card_grant: 'Card grants returned',
			bank_account_transaction: 'Bank deposits',
			check: 'Checks',
			ach_transfer: 'ACH transfers',
			hcb_fee: 'Fee refunds',
			// HCB leaves check deposits without a type.
			other: 'Check deposits'
		},
		out: {
			card_charge: 'Card spending',
			card_force_capture: 'Card spending',
			transfer: 'Transfers out',
			card_grant: 'Card grants',
			reimbursed_expense: 'Reimbursements',
			hcb_fee: 'HCB fees',
			ach_transfer: 'ACH transfers',
			check: 'Checks',
			wire_transfer: 'Wires',
			wise_transfer: 'Wise transfers',
			paypal_transfer: 'PayPal',
			bank_account_transaction: 'Bank payments',
			donation: 'Donations refunded',
			invoice: 'Invoices refunded'
		}
	};
	const name = (type: string, side: Side) => NAMES[side][type] ?? typeLabel(type).replace(/^./, (c) => c.toUpperCase());

	interface Node {
		side: Side;
		type: string;
		label: string;
		cents: number;
		count: number;
	}

	// Up to six kinds a side; ones under 2% of the side's money go into Other, so every label has room.
	function fold(flows: Flow[], side: Side): Node[] {
		const total = flows.reduce((n, f) => n + f.cents, 0);
		const shown = flows.filter((f, i) => i < 6 && f.cents >= total * 0.02 && !(side === 'out' && f.type === 'other'));
		const rest = flows.filter((f) => !shown.includes(f));
		const nodes: Node[] = shown.map((f) => ({ side, type: f.type, label: name(f.type, side), cents: f.cents, count: f.count }));
		if (rest.length) {
			nodes.push({ side, type: '', label: 'Other', cents: rest.reduce((n, f) => n + f.cents, 0), count: rest.reduce((n, f) => n + f.count, 0) });
		}
		return nodes;
	}

	const left = $derived(fold(inflows, 'in'));
	const right = $derived(fold(outflows, 'out'));
	const totalIn = $derived(left.reduce((n, f) => n + f.cents, 0));
	const totalOut = $derived(right.reduce((n, f) => n + f.cents, 0));

	// The server draws at the width charts had last time, so nothing resizes on load.
	let room = $state((page.data.view as View | undefined)?.chartWidth ?? 0);
	$effect(() => {
		if (room > 0) saveChartWidth(room);
	});
	const width = $derived(room || 800);
	const LABEL = $derived(width < 560 ? 110 : 190);
	const NODE = 10;
	const GAP = 12;
	const SLOT = 32; // the least height a kind gets, so its two label lines never touch the next one's
	const BASE = 300;

	const layout = $derived.by(() => {
		const sides = [left, right].filter((s) => s.length);
		const scale = Math.min(...sides.map((s) => (BASE - (s.length - 1) * GAP) / (s.reduce((n, f) => n + f.cents, 0) || 1)));
		const stack = (nodes: Node[], x: number) => {
			let y = 0;
			return nodes.map((n) => {
				const h = Math.max(1, n.cents * scale);
				const slot = Math.max(h, SLOT);
				const at = { ...n, x, y: y + (slot - h) / 2, h, mid: y + slot / 2 };
				y += slot + GAP;
				return at;
			});
		};
		const l = stack(left, LABEL);
		const r = stack(right, width - LABEL - NODE);
		const sideH = (s: { mid: number; h: number }[]) => (s.length ? Math.max(...s.map((n) => n.mid + Math.max(n.h, SLOT) / 2)) : 0);
		const centerH = Math.max(totalIn, totalOut) * scale;
		const height = Math.max(sideH(l), sideH(r), centerH) + 2;
		// Each side's group sits in the middle of the chart's height.
		const shift = (s: typeof l) => {
			const d = (height - sideH(s)) / 2;
			return s.map((n) => ({ ...n, y: n.y + d, mid: n.mid + d }));
		};
		const cx = width / 2 - NODE / 2;
		const cy = (height - centerH) / 2;
		return { scale, height, left: shift(l), right: shift(r), cx, cy, centerH };
	});

	// A band from one node's edge to the other's, curving halfway.
	function band(x0: number, y0: number, x1: number, y1: number, h: number) {
		const m = (x0 + x1) / 2;
		return `M${x0},${y0}C${m},${y0} ${m},${y1} ${x1},${y1}L${x1},${y1 + h}C${m},${y1 + h} ${m},${y0 + h} ${x0},${y0 + h}Z`;
	}

	const links = $derived.by(() => {
		const { left: l, right: r, cx, cy, centerH, scale } = layout;
		let yin = cy + (centerH - totalIn * scale) / 2;
		let yout = cy + (centerH - totalOut * scale) / 2;
		return [
			...l.map((n) => {
				const d = band(n.x + NODE, n.y, cx, yin, n.h);
				yin += n.h;
				return { node: n, d };
			}),
			...r.map((n) => {
				const d = band(cx + NODE, yout, n.x, n.y, n.h);
				yout += n.h;
				return { node: n, d };
			})
		];
	});

	// Raw: a proxied copy would never be === the node it came from.
	let active = $state.raw<Node | null>(null);
	const share = (n: Node) => Math.round((n.cents / (n.side === 'in' ? totalIn : totalOut)) * 100);
	// Untyped rows and Other have no type to search by.
	const link = (n: Node) => (href && n.type && n.type !== 'other' ? href(n.type, n.side) : null);

	let tipAt = $state({ x: 0, y: 0 });
	function hover(e: PointerEvent, n: Node) {
		active = n;
		const box = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
		tipAt = { x: e.clientX - box.left, y: e.clientY - box.top };
	}
	function open(n: Node) {
		const to = link(n);
		if (to) goto(to);
	}
	const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
</script>

{#if left.length || right.length}
	<div class="flow" bind:clientWidth={room}>
		<svg {width} height={layout.height} viewBox="0 0 {width} {layout.height}" aria-hidden="true">
			{#each links as l (l.node.side + l.node.type)}
				<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
				<path
					d={l.d}
					class="link"
					class:on={active?.side === l.node.side && active?.type === l.node.type}
					class:linked={!!link(l.node)}
					onpointermove={(e) => hover(e, l.node)}
					onpointerleave={() => (active = null)}
					onclick={() => open(l.node)}
				/>
			{/each}
			{#each [...layout.left, ...layout.right] as n (n.side + n.type)}
				<rect x={n.x} y={n.y} width={NODE} height={n.h} class="node" />
				<text x={n.side === 'in' ? n.x - 8 : n.x + NODE + 8} y={n.mid - 2} text-anchor={n.side === 'in' ? 'end' : 'start'} class="name"
					>{n.label}</text
				>
				<text x={n.side === 'in' ? n.x - 8 : n.x + NODE + 8} y={n.mid + 13} text-anchor={n.side === 'in' ? 'end' : 'start'} class="value"
					>{money(n.cents)}</text
				>
			{/each}
			<rect x={layout.cx} y={layout.cy} width={NODE} height={layout.centerH} class="node center" />
		</svg>
		<p class="caption">
			<span>{money(totalIn)} in</span>
			<strong>{short(center, 40)}</strong>
			<span>{money(totalOut)} out</span>
		</p>
		{#if active}
			<div class="tip" style:left="{Math.min(Math.max(tipAt.x, 100), width - 100)}px" style:top="{tipAt.y}px">
				<strong>{money(active.cents)}</strong>
				<span>{active.label}, {share(active)}% of money {active.side}</span>
				<span class="muted">{count(active.count)} transaction{active.count === 1 ? '' : 's'}</span>
			</div>
		{/if}
	</div>
	<table class="sr-only">
		<caption>Money in and out of {center}, by kind</caption>
		<thead><tr><th>Direction</th><th>Kind</th><th>Amount</th><th>Transactions</th></tr></thead>
		<tbody>
			{#each [...left, ...right] as n (n.side + n.type)}
				<tr><td>{n.side === 'in' ? 'In' : 'Out'}</td><td>{n.label}</td><td>{money(n.cents)}</td><td>{count(n.count)}</td></tr>
			{/each}
		</tbody>
	</table>
{/if}

<style>
	.flow {
		position: relative;
		margin-bottom: 1.5rem;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.link {
		fill: var(--heat-2);
		opacity: 0.45;
		transition: opacity 0.1s;
	}
	.link.on {
		fill: var(--heat-3);
		opacity: 0.85;
	}
	.linked {
		cursor: pointer;
	}
	.node {
		fill: var(--accent-ink);
	}
	.name {
		fill: var(--text);
		font-size: 13px;
	}
	.value {
		fill: var(--muted);
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}
	.caption {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		margin: 0.5rem 0 0;
		color: var(--muted);
		font-size: var(--fs-sm);
		font-variant-numeric: tabular-nums;
	}
	.caption strong {
		color: var(--text);
		font-weight: 600;
		text-align: center;
	}
	.tip {
		position: absolute;
		transform: translate(-50%, calc(-100% - 10px));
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

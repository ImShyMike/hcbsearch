<script lang="ts">
	// Where the money came from (left) and where it went (right), each kind of transaction a band as thick as its money.
	import { page } from '$app/state';
	import Sankey, { type SankeyLink, type SankeyNode } from './Sankey.svelte';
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
			check_deposit: 'Check deposits',
			// Money HCB sends without a type.
			other: 'No type'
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

	// Up to six kinds a side; ones under 1.5% of the side's money go into Other, so every label has room.
	function fold(flows: Flow[], side: Side): Node[] {
		const total = flows.reduce((n, f) => n + f.cents, 0);
		const shown = flows.filter((f, i) => i < 6 && f.cents >= total * 0.015 && !(side === 'out' && f.type === 'other'));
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
	const width = $derived(Math.max(320, (room || 800) - 8));
	// Room for the names beside each side; on a phone the bands get what's left.
	const narrow = $derived(width < 560);

	const share = (n: Node) => Math.round((n.cents / (n.side === 'in' ? totalIn : totalOut)) * 100);
	// Other is a mix of kinds, so it has no one search. Untyped rows search as type:other.
	const link = (n: Node) => (href && n.type ? href(n.type, n.side) : undefined);
	const tip = (n: Node) =>
		`${n.label}: ${money(n.cents)}, ${share(n)}% of money ${n.side}, ${count(n.count)} transaction${n.count === 1 ? '' : 's'}`;
	const id = (n: Node) => `${n.side}:${n.type}`;

	const chart = $derived.by(() => {
		const node = (n: Node): SankeyNode => ({ id: id(n), label: n.label, value: n.cents, href: link(n), tip: tip(n) });
		const middle: SankeyNode = {
			id: 'center',
			label: center,
			value: Math.max(totalIn, totalOut),
			bare: true,
			tip: `${center}: ${money(totalIn)} in, ${money(totalOut)} out`
		};
		const links: SankeyLink[] = [
			...left.map((n): SankeyLink => ({ from: id(n), to: 'center', value: n.cents, tone: 'green', tip: tip(n) })),
			...right.map((n): SankeyLink => ({ from: 'center', to: id(n), value: n.cents, tone: 'accent', tip: tip(n) }))
		];
		return { columns: [left.map(node), [middle], right.map(node)], links };
	});
	const height = $derived(Math.max(260, Math.max(left.length, right.length) * 44));
	const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
</script>

{#if left.length || right.length}
	<div class="flow" bind:clientWidth={room}>
		<Sankey
			columns={chart.columns}
			links={chart.links}
			{width}
			{height}
			left={narrow ? 134 : 200}
			right={narrow ? 140 : 200}
			min={320}
			label="Money in and out of {center}, by kind"
		/>
		<p class="caption">
			<span>{money(totalIn)} in</span>
			<strong>{short(center, 40)}</strong>
			<span>{money(totalOut)} out</span>
		</p>
	</div>
	<div class="visually-hidden">
		<table>
			<caption>Money in and out of {center}, by kind</caption>
			<thead><tr><th>Direction</th><th>Kind</th><th>Amount</th><th>Transactions</th></tr></thead>
			<tbody>
				{#each [...left, ...right] as n (n.side + n.type)}
					<tr><td>{n.side === 'in' ? 'In' : 'Out'}</td><td>{n.label}</td><td>{money(n.cents)}</td><td>{count(n.count)}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style>
	.flow {
		margin-bottom: 1.5rem;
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
</style>

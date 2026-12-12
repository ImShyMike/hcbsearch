<script lang="ts">
	// Where the money came from (left) and where it went (right), each kind of transaction a band as thick as its money.
	// Detailed adds who it came from and who got it on the outside, loaded when it's asked for.
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import Sankey, { type SankeyLink, type SankeyNode } from './Sankey.svelte';
	import { saveChartWidth, type View } from '#lib/view.ts';
	import { keepInUrl } from '#lib/url-state.ts';
	import { count, money, typeLabel } from '#lib/format.ts';
	import type { Flow, FlowEnd } from '#lib/server/viz.ts';

	type Side = 'in' | 'out';
	let {
		inflows,
		outflows,
		center,
		href,
		source,
		held = false
	}: {
		inflows: Flow[];
		outflows: Flow[];
		center: string;
		href?: (type: string, side: Side) => string;
		/** The /api/flow query for the detailed view, such as "org=hq". Without it there's only the simple one. */
		source?: string;
		/** Show what's left (money in minus money out) as a band of its own, for an org's or every org's money. */
		held?: boolean;
	} = $props();

	const NAMES: Record<Side, Record<string, string>> = {
		in: {
			donation: 'Donations',
			invoice: 'Invoices',
			transfer: 'Transfers in',
			card_charge: 'Card refunds',
			grant_card: 'Card grant refunds',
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
			grant_card: 'Card grant spending',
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
	const kept = $derived(held ? totalIn - totalOut : 0);

	// The server draws at the width charts had last time, so nothing resizes on load.
	let room = $state((page.data.view as View | undefined)?.chartWidth ?? 0);
	// Expanded, the chart fills the window below the switch and above the totals.
	let screenH = $state(0);
	// Both start from the address, so a shared link opens the same view.
	const linked = untrack(() => !!source);
	let detailed = $state(linked && page.url.searchParams.get('flow') === 'detailed');
	let big = $state(linked && page.url.searchParams.has('big'));
	let ends = $state.raw<FlowEnd[] | null>(null);
	let failed = $state(false);
	$effect(() => {
		if (room > 0 && !big) saveChartWidth(room);
	});
	let mounted = $state(false);
	onMount(() => (mounted = true));
	$effect(() => {
		const state = { flow: detailed ? 'detailed' : null, big };
		// keepInUrl reads the address it changes, so only the switches may rerun this.
		if (mounted && source) untrack(() => keepInUrl(state));
	});
	$effect(() => {
		if (!detailed || !source || ends || failed) return;
		fetch(`/api/flow?${source}`)
			.then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
			.then((rows: FlowEnd[]) => (ends = rows))
			.catch(() => (failed = true));
	});
	$effect(() => {
		if (!big) return;
		// The chart covers the page, so the page's own scrollbar only gets in the way.
		document.documentElement.classList.add('flow-big');
		const esc = (e: KeyboardEvent) => e.key === 'Escape' && (big = false);
		addEventListener('keydown', esc);
		return () => {
			removeEventListener('keydown', esc);
			document.documentElement.classList.remove('flow-big');
		};
	});

	const width = $derived(Math.max(320, (room || 800) - 8));
	// Room for the names beside each side; on a phone the bands get what's left.
	const narrow = $derived(width < 560);
	const showEnds = $derived(detailed && !!ends);

	const share = (n: Node) => Math.round((n.cents / (n.side === 'in' ? totalIn : totalOut)) * 100);
	// Other is a mix of kinds, so it has no one search. Untyped rows search as type:other.
	const link = (n: Node) => (href && n.type ? href(n.type, n.side) : undefined);
	const tip = (n: Node) =>
		`${n.label}: ${money(n.cents)}, ${share(n)}% of money ${n.side}, ${count(n.count)} transaction${n.count === 1 ? '' : 's'}`;
	const id = (n: Node) => `${n.side}:${n.type}`;

	const REST: Record<string, string> = {
		card_charge: 'Other merchants',
		card_force_capture: 'Other merchants',
		grant_card: 'Other merchants',
		transfer: 'Other organizations',
		card_grant: 'Other grant recipients',
		reimbursed_expense: 'Other people',
		donation: 'Other donors',
		invoice: 'Other sponsors',
		ach_transfer: 'Other payees',
		check: 'Other payees',
		wire_transfer: 'Other payees',
		wise_transfer: 'Other payees',
		paypal_transfer: 'Other payees'
	};
	// The leftover of a kind: "Other merchants" beside named ones, the kind's own name when none have names.
	function restName(kind: string, type: string, side: Side, named: boolean) {
		if (kind === `${side}:`) return 'Everyone else';
		return named ? (REST[type] ?? `Other ${name(type, side).toLowerCase()}`) : name(type, side);
	}

	const chart = $derived.by(() => {
		const node = (n: Node): SankeyNode => ({ id: id(n), label: n.label, value: n.cents, href: link(n), tip: tip(n) });
		const middle: SankeyNode = {
			id: 'center',
			label: center,
			value: Math.max(totalIn, totalOut),
			bare: true,
			tip: `${center}: ${money(totalIn)} in, ${money(totalOut)} out`
		};
		const outs = right.map(node);
		const links: SankeyLink[] = [
			...left.map((n): SankeyLink => ({ from: id(n), to: 'center', value: n.cents, tone: 'green', tip: tip(n) })),
			...right.map((n): SankeyLink => ({ from: 'center', to: id(n), value: n.cents, tone: 'accent', tip: tip(n) }))
		];
		if (kept > 0) {
			const tipKept = `Balance: ${money(kept)}, money in minus money out`;
			outs.push({ id: 'kept', label: 'Balance', value: kept, tone: 'gray', tip: tipKept });
			links.push({ from: 'center', to: 'kept', value: kept, tone: 'gray', tip: tipKept });
		}
		if (!showEnds || !ends) return { columns: [left.map(node), [middle], outs], links };

		// Who it came from and who got it, joined to their kind. A kind folded into Other joins Other.
		const kindOf = (side: Side, type: string) => {
			const t = type === 'card_force_capture' ? 'card_charge' : type;
			return (side === 'in' ? left : right).some((n) => n.type === t) ? `${side}:${t}` : `${side}:`;
		};
		// Names stay together by kind, in the kinds' order, so their bands don't cross. Each kind ends with its
		// own rest ("Other merchants"), so a big leftover doesn't pull every kind's bands into one bar.
		const outer: Record<Side, SankeyNode[]> = { in: [], out: [] };
		for (const side of ['in', 'out'] as const) {
			const kinds = (side === 'in' ? left : right).map(id);
			const at = (kind: string) => (kinds.includes(kind) ? kinds.indexOf(kind) : kinds.length);
			const tone = side === 'in' ? 'green' : 'accent';
			const byKind = new Map<string, { named: { node: SankeyNode; link: SankeyLink }[]; rest: SankeyLink[]; restCents: number; type: string }>();
			for (const e of ends.filter((x) => x.side === side)) {
				const kind = kindOf(side, e.type);
				const group = byKind.get(kind) ?? { named: [], rest: [], restCents: 0, type: e.type };
				byKind.set(kind, group);
				const what = name(e.type, side).toLowerCase();
				const nid = e.name ? `${side}|${e.type}|${e.href ?? ''}|${e.name}` : `${side}|rest|${kind}`;
				const t = e.name
					? `${e.name}: ${money(e.cents)} (${what}), ${count(e.count)} transaction${e.count === 1 ? '' : 's'}`
					: `${restName(kind, group.type, side, group.named.length > 0)}: ${money(e.cents)} (${what})`;
				const link: SankeyLink = side === 'in' ? { from: nid, to: kind, value: e.cents, tone, tip: t } : { from: kind, to: nid, value: e.cents, tone, tip: t };
				if (e.name) group.named.push({ link, node: { id: nid, label: e.name, value: e.cents, href: e.href ?? undefined, tip: t, group: kind } });
				else {
					group.restCents += e.cents;
					group.rest.push(link);
				}
			}
			outer[side] = [];
			for (const [kind, group] of [...byKind].sort((a, b) => at(a[0]) - at(b[0]))) {
				group.named.sort((a, b) => b.node.value - a.node.value);
				outer[side].push(...group.named.map((n) => n.node));
				// Bands leave and join each bar in the order they're listed, so they go in the names' order too.
				links.push(...group.named.map((n) => n.link));
				if (group.restCents > 0) {
					const label = restName(kind, group.type, side, group.named.length > 0);
					outer[side].push({ id: `${side}|rest|${kind}`, label, value: group.restCents, tip: `${label}: ${money(group.restCents)}`, group: kind });
					links.push(...group.rest);
				}
			}
		}
		return { columns: [outer.in, left.map(node), [middle], outs, outer.out], links };
	});
	const rows = $derived(Math.max(...chart.columns.map((c) => c.length)));
	const height = $derived(
		big && screenH > 0 ? Math.max(360, screenH - 140) : showEnds ? Math.max(420, rows * 30) : Math.max(260, Math.max(left.length, right.length + (kept > 0 ? 1 : 0)) * 44)
	);
	const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
</script>

<svelte:window bind:innerHeight={screenH} />

{#if left.length || right.length}
	<div class="flow" class:big>
		{#if source}
			<div class="tools">
				<div class="modes" role="group" aria-label="How much to show">
					<button type="button" aria-pressed={!detailed} onclick={() => (detailed = false)}>Simple</button>
					<button type="button" aria-pressed={detailed} onclick={() => (detailed = true)}>Detailed</button>
				</div>
				{#if detailed && !ends && !failed}<span class="muted note">Loading names…</span>{/if}
				{#if failed}<span class="muted note">Couldn't load the names.</span>{/if}
				<button type="button" class="tool" onclick={() => (big = !big)}
					>{#if big}<Minimize2 size={14} aria-hidden="true" />Shrink{:else}<Maximize2 size={14} aria-hidden="true" />Expand{/if}</button
				>
			</div>
		{/if}
		<div class="body" bind:clientWidth={room}>
			<Sankey
				columns={chart.columns}
				links={chart.links}
				{width}
				{height}
				left={showEnds ? 240 : narrow ? 134 : 200}
				right={showEnds ? 240 : narrow ? 140 : 200}
				min={showEnds ? 760 : 320}
				label="Money in and out of {center}, by kind{showEnds ? ', with who it came from and went to' : ''}"
			/>
		</div>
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
	/* Expanded: the chart covers the screen. */
	.flow.big {
		position: fixed;
		inset: 0;
		z-index: 200;
		margin: 0;
		padding: 1rem;
		background: var(--bg);
		display: flex;
		flex-direction: column;
	}
	:global(html.flow-big) {
		overflow: hidden;
	}
	.flow.big .body {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.tools {
		display: flex;
		align-items: center;
		gap: 1rem;
		margin-bottom: 0.5rem;
	}
	.tools .tool {
		margin-left: auto;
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
	.note {
		font-size: var(--fs-sm);
	}
	.tool {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font: inherit;
		font-size: 0.85rem;
		padding: 0.3rem 0.8rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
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

<script lang="ts">
	// One person's money: from the orgs it came out of, by how it moved, to who or what got it.
	import Sankey, { type SankeyLink, type SankeyNode, type Tone } from '#lib/components/Sankey.svelte';
	import { count, merchantHref, money } from '#lib/format.ts';
	import type { MoveKind, PersonMove } from '#lib/server/charts.ts';

	let {
		moves: everything,
		org = $bindable(null),
		width = 800,
		height = 820
	}: {
		moves: PersonMove[];
		/** Only this org's money (an org id), or all of it. */
		org?: string | null;
		width?: number;
		height?: number;
	} = $props();

	const KINDS: Record<MoveKind, { label: string; tone: Tone }> = {
		card: { label: 'Card transactions', tone: 'accent' },
		grantcard: { label: 'Card grant spending', tone: 'accent' },
		grant: { label: 'Grants given', tone: 'accent' },
		payment: { label: 'Payments sent', tone: 'ink' },
		reimbursed: { label: 'Paid back', tone: 'green' },
		transfer: { label: 'Transfers', tone: 'gray' }
	};
	const ORGS = 10;
	const TARGETS = 16;

	const moves = $derived(everything.filter((m) => !org || m.org_id === org));

	const chart = $derived.by(() => {
		const sumBy = <K,>(key: (m: PersonMove) => K) => {
			const map = new Map<K, number>();
			for (const m of moves) map.set(key(m), (map.get(key(m)) ?? 0) + m.amount);
			return [...map].sort((a, b) => b[1] - a[1]);
		};
		const orgs = sumBy((m) => m.org_id);
		const topOrgs = new Set(orgs.slice(0, ORGS).map(([id]) => id));
		const orgOf = (m: PersonMove) => (topOrgs.has(m.org_id) ? m.org_id : 'other-orgs');
		// Two people or orgs can share a name, so their own page keeps them apart; other names go together.
		const who = (m: PersonMove) => (m.href && /^\/(user|org|private)\//.test(m.href) ? m.href : '');
		const keyOf = (m: PersonMove) => `${m.kind}|${who(m)}|${m.target}`;
		const targets = sumBy(keyOf);
		const hrefOf = new Map(moves.filter((m) => m.href).map((m) => [keyOf(m), m.href!]));
		// Searches stay on the one org when the chart does.
		const slug = org ? moves.find((m) => m.org_slug)?.org_slug : null;
		const linkTo = (key: string) => {
			const href = hrefOf.get(key);
			return href?.startsWith('/?q=') && slug ? href + encodeURIComponent(` org:${slug}`) : href;
		};
		const topTargets = new Set(targets.slice(0, TARGETS).map(([k]) => k));
		const targetOf = (m: PersonMove) => (topTargets.has(keyOf(m)) ? `t|${keyOf(m)}` : 'other-targets');

		const name = new Map(moves.map((m) => [m.org_id, { name: m.org_name ?? 'An org that isn’t public', slug: m.org_slug }]));
		const orgNodes: SankeyNode[] = orgs.slice(0, ORGS).map(([id, v]) => ({
			id,
			label: name.get(id)!.name,
			value: v,
			href: name.get(id)!.slug ? `/org/${name.get(id)!.slug}` : undefined,
			pick: true,
			tip: `${name.get(id)!.name}: ${money(v)}. Click to see only this org`
		}));
		const rest = orgs.slice(ORGS).reduce((n, [, v]) => n + v, 0);
		if (rest > 0) orgNodes.push({ id: 'other-orgs', label: `${count(orgs.length - ORGS)} more orgs`, value: rest });

		const kindNodes: SankeyNode[] = sumBy((m) => m.kind).map(([k, v]) => ({ id: k, label: KINDS[k].label, value: v, tone: KINDS[k].tone, strong: true }));

		const targetNodes: SankeyNode[] = targets.slice(0, TARGETS).map(([key, v]) => {
			const [, kind, , target] = /^([^|]*)\|([^|]*)\|(.*)$/s.exec(key) as unknown as [string, MoveKind, string, string];
			return {
				id: `t|${key}`,
				label: target,
				value: v,
				href: kind === 'card' || kind === 'grantcard' ? merchantHref(target) : linkTo(key),
				tip: `${target}: ${money(v)} (${KINDS[kind].label.toLowerCase()})`
			};
		});
		const restT = targets.slice(TARGETS).reduce((n, [, v]) => n + v, 0);
		if (restT > 0) targetNodes.push({ id: 'other-targets', label: 'Everyone else', value: restT });

		const links = new Map<string, SankeyLink>();
		const add = (from: string, to: string, m: PersonMove, tip: string) => {
			const key = `${from}>${to}`;
			const l = links.get(key) ?? { from, to, value: 0, tone: KINDS[m.kind].tone, tip };
			l.value += m.amount;
			links.set(key, l);
		};
		for (const m of moves) {
			const o = orgOf(m);
			add(o, m.kind, m, `${o === 'other-orgs' ? 'More orgs' : (m.org_name ?? 'An org')}: ${KINDS[m.kind].label.toLowerCase()}`);
			add(m.kind, targetOf(m), m, `${KINDS[m.kind].label}: ${targetOf(m) === 'other-targets' ? 'everyone else' : m.target}`);
		}
		const list = [...links.values()];
		for (const l of list) l.tip = `${l.tip}, ${money(l.value)}`;
		return { columns: [orgNodes, kindNodes, targetNodes], links: list };
	});
</script>

{#if moves.length}
	<Sankey {width} {height} columns={chart.columns} links={chart.links} onpick={(id) => (org = org ? null : id)} label="Money this person moved, from orgs, by kind, to who got it" />
{:else}
	<p class="muted">No money moved by them{org ? ' on this team' : ''}.</p>
{/if}

<style>
	.muted {
		color: var(--muted);
		font-size: 0.85rem;
	}
</style>

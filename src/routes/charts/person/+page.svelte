<script lang="ts">
	// Follow one person's money: from the orgs it came out of, by how it moved, to who or what got it.
	import Avatar from '#lib/components/Avatar.svelte';
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import Sankey, { type SankeyLink, type SankeyNode, type Tone } from '#lib/components/Sankey.svelte';
	import { count, merchantHref, money } from '#lib/format.ts';
	import type { MoveKind, PersonMove } from '#lib/server/charts.ts';

	let { data } = $props();

	const KINDS: Record<MoveKind, { label: string; tone: Tone }> = {
		card: { label: 'Card transactions', tone: 'accent' },
		grant: { label: 'Grants given', tone: 'accent' },
		payment: { label: 'Payments sent', tone: 'ink' },
		reimbursed: { label: 'Paid back', tone: 'green' },
		transfer: { label: 'Transfers', tone: 'gray' }
	};
	const ORGS = 10;
	const TARGETS = 16;

	let org = $state<string | null>(null);
	$effect(() => {
		void data.user;
		org = null;
	});

	const moves = $derived<PersonMove[]>((data.money?.moves ?? []).filter((m) => !org || m.org_id === org));
	const total = $derived(moves.reduce((n, m) => n + m.amount, 0));
	const orgCount = $derived(new Set((data.money?.moves ?? []).map((m) => m.org_id)).size);

	const chart = $derived.by(() => {
		const sumBy = <K,>(key: (m: PersonMove) => K) => {
			const map = new Map<K, number>();
			for (const m of moves) map.set(key(m), (map.get(key(m)) ?? 0) + m.amount);
			return [...map].sort((a, b) => b[1] - a[1]);
		};
		const orgs = sumBy((m) => m.org_id);
		const topOrgs = new Set(orgs.slice(0, ORGS).map(([id]) => id));
		const orgOf = (m: PersonMove) => (topOrgs.has(m.org_id) ? m.org_id : 'other-orgs');
		const targets = sumBy((m) => `${m.kind}|${m.target}`);
		const topTargets = new Set(targets.slice(0, TARGETS).map(([k]) => k));
		const targetOf = (m: PersonMove) => (topTargets.has(`${m.kind}|${m.target}`) ? `t|${m.kind}|${m.target}` : 'other-targets');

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
			const [kind, target] = key.split(/\|(.*)/s) as [MoveKind, string];
			return {
				id: `t|${key}`,
				label: target,
				value: v,
				href: kind === 'card' ? merchantHref(target) : undefined,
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

	const flags = $derived.by(() => {
		const f = data.money?.flags;
		const u = data.user?.id;
		if (!f || !u) return [];
		const q = (s: string) => `/?q=${encodeURIComponent(`user:${u} ${s}`)}`;
		return [
			{ label: 'Card transactions missing a receipt', n: f.missing, amount: f.missing_amount, href: q('is:missing-receipt') },
			{ label: 'Card grants they gave to themselves', n: f.self_grants, amount: f.self_grant_amount },
			{ label: 'Payments to a payee with their name', n: f.self_pay, amount: f.self_pay_amount },
			{ label: 'Declined card transactions', n: f.declined, amount: f.declined_amount, href: q('is:never-settled') },
			{ label: 'Card refunds', n: f.refunds, amount: f.refund_amount, href: q('type:card_charge is:income') }
		];
	});
</script>

<Meta title={data.user ? `${data.user.full_name ?? 'Someone'}'s money` : 'Follow a person'} description="Where one person's money on HCB went." index={false} />

<ChartTabs />
<h1>Follow a person's money</h1>
<form method="get" class="find">
	<input name="q" value={data.q} placeholder="Search people by name" aria-label="Search people by name" />
	<button type="submit">Search</button>
</form>

{#if data.people}
	{#if data.people.rows.length}
		<ul class="people">
			{#each data.people.rows as p (p.id)}
				<li>
					<a href="?u={p.id}"><Avatar src={p.photo} name={p.name ?? ''} kind="user" label={p.name ?? 'No name'} /></a>
					<span class="muted">{count(p.org_count)} {p.org_count === 1 ? 'org' : 'orgs'}, {count(p.txns)} transactions, {money(p.spent)} spent</span>
				</li>
			{/each}
		</ul>
		{#if data.people.total > data.people.rows.length}<p class="muted">Showing {data.people.rows.length} of {count(data.people.total)}. More of the name narrows it down.</p>{/if}
	{:else}
		<p class="muted">No one by that name.</p>
	{/if}
{/if}

{#if data.user && data.money}
	<section class="who">
		<h2><a href="/user/{data.user.id}"><Avatar src={data.user.photo} name={data.user.full_name ?? ''} kind="user" size={28} label={data.user.full_name ?? 'No name'} /></a></h2>
		<p class="muted">
			Moved {money(total)} out of {count(org ? 1 : orgCount)} {orgCount === 1 && !org ? 'org' : 'orgs'}{#if data.money.grantsIn.n}, and got {count(data.money.grantsIn.n)} card
				grants worth {money(data.money.grantsIn.given)}{/if}.
			{#if org}<button type="button" class="link" onclick={() => (org = null)}>Show every org</button>{:else if orgCount > 1}Click an org to see only its money.{/if}
		</p>
	</section>

	{#if moves.length}
		<Sankey columns={chart.columns} links={chart.links} onpick={(id) => (org = org ? null : id)} label="Money this person moved, from orgs, by kind, to who got it" />
	{:else}
		<p class="muted">No money moved by them here.</p>
	{/if}

	<h2>Worth a look</h2>
	<table class="flags">
		<tbody>
			{#each flags as f (f.label)}
				<tr class:zero={!f.n}>
					<td>{#if f.href && f.n}<a href={f.href}>{f.label}</a>{:else}{f.label}{/if}</td>
					<td class="num">{count(f.n)}</td>
					<td class="num">{money(f.amount)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="muted">
		These cover all their orgs. A card transaction is the cardholder's, a reimbursement is the person paid back, and a payment is whoever sent it.
		<a href="/user/{data.user.id}">All their transactions</a>
	</p>
{:else if !data.people}
	<p class="muted">Search for someone to see where the money they moved went.</p>
{/if}

<style>
	h1 {
		font-size: 1.25rem;
		margin: 0 0 0.6rem;
	}
	h2 {
		font-size: 1.05rem;
		margin: 1.25rem 0 0.4rem;
	}
	.muted {
		color: var(--muted);
		font-size: 0.85rem;
	}
	.find {
		display: flex;
		gap: 0.5rem;
		max-width: 520px;
	}
	.find input {
		flex: 1;
		min-width: 0;
		padding: 0.45rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		font: inherit;
		background: var(--surface);
		color: var(--text);
	}
	.find button {
		font: inherit;
		padding: 0.45rem 0.9rem;
		border: 1px solid var(--accent-ink);
		border-radius: 6px;
		background: var(--accent);
		color: var(--on-accent);
		cursor: pointer;
	}
	.people {
		list-style: none;
		padding: 0;
		margin: 0.8rem 0 0.4rem;
		max-width: 720px;
	}
	.people li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.4rem 0;
		border-bottom: 1px solid var(--border);
	}
	.who h2 a {
		color: var(--text);
		text-decoration: none;
	}
	.who h2 a:hover {
		text-decoration: underline;
	}
	.who .muted {
		margin: 0 0 1rem;
	}
	.link {
		all: unset;
		cursor: pointer;
		color: var(--accent-ink);
		text-decoration: underline;
	}
	.flags {
		max-width: 560px;
	}
	.flags tr.zero td {
		color: var(--muted);
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
</style>

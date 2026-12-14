<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { SvelteSet } from 'svelte/reactivity';
	import { count, money } from '#lib/format.ts';
	import { img } from '#lib/image.ts';

	type Row = {
		id: string;
		slug: string;
		name: string;
		logo: string | null;
		parent: string;
		tags: string[];
		team: number;
		balance_cents: number | null;
		total_raised_cents: number | null;
	};
	type Node = Row & { kids: Node[]; below: number; subBalance: number };
	type Key = 'name' | 'team' | 'balance' | 'raised' | 'subs';

	let { rows }: { rows: Row[] } = $props();

	let sort = $state<Key>('balance');
	let desc = $state(true);
	let q = $state('');
	const opened = new SvelteSet<string>();

	/** The sub-orgs right under this org, each holding its own, with what everything under it adds up to. */
	const tree = $derived.by(() => {
		const byId = new Map<string, Node>(rows.map((r) => [r.id, { ...r, kids: [], below: 0, subBalance: 0 }]));
		const top: Node[] = [];
		for (const n of byId.values()) (byId.get(n.parent)?.kids ?? top).push(n);
		const sum = (n: Node) => {
			for (const k of n.kids) {
				sum(k);
				n.below += 1 + k.below;
				n.subBalance += (k.balance_cents ?? 0) + k.subBalance;
			}
		};
		top.forEach(sum);
		return top;
	});
	const nested = $derived(rows.length > tree.length);
	const totals = $derived({
		balance: rows.reduce((t, r) => t + (r.balance_cents ?? 0), 0),
		raised: rows.reduce((t, r) => t + (r.total_raised_cents ?? 0), 0)
	});

	const value = (n: Node) =>
		sort === 'team' ? n.team : sort === 'balance' ? (n.balance_cents ?? -Infinity) : sort === 'raised' ? (n.total_raised_cents ?? -Infinity) : n.subBalance;
	const byName = (a: Node, b: Node) => a.name.localeCompare(b.name);
	const order = (list: Node[]) =>
		[...list].sort((a, b) => (sort === 'name' ? byName(a, b) * (desc ? -1 : 1) : (value(b) - value(a)) * (desc ? 1 : -1) || byName(a, b)));

	const needle = $derived(q.trim().toLowerCase());
	const hit = (n: Node) => n.name.toLowerCase().includes(needle) || n.slug.includes(needle) || n.tags.some((t) => t.toLowerCase().includes(needle));

	/** The rows to show, in order. While searching, that's the matches and the orgs above them, opened. */
	const shown = $derived.by(() => {
		const keep = new Map<Node, boolean>();
		const mark = (n: Node) => {
			let k = hit(n);
			for (const c of n.kids) if (mark(c)) k = true;
			keep.set(n, k);
			return k;
		};
		if (needle) tree.forEach(mark);
		const out: { n: Node; depth: number; open: boolean }[] = [];
		const walk = (list: Node[], depth: number) => {
			for (const n of order(list)) {
				if (needle && !keep.get(n)) continue;
				const open = needle ? n.kids.some((k) => keep.get(k)) : opened.has(n.id);
				out.push({ n, depth, open });
				if (open) walk(n.kids, depth + 1);
			}
		};
		walk(tree, 0);
		return out;
	});

	function pick(key: Key) {
		if (sort === key) desc = !desc;
		else {
			sort = key;
			desc = key !== 'name';
		}
	}
	const toggle = (id: string) => (opened.has(id) ? opened.delete(id) : opened.add(id));
</script>

{#snippet head(key: Key, label: string)}
	<th class:num={key !== 'name'} aria-sort={sort === key ? (desc ? 'descending' : 'ascending') : undefined}>
		<button type="button" class="sort" onclick={() => pick(key)}>{label}{sort === key ? (desc ? ' ↓' : ' ↑') : ''}</button>
	</th>
{/snippet}

<div class="top">
	<p class="muted">
		{count(rows.length)} sub-orgs{nested ? ', counting their own sub-orgs,' : ''} hold {money(totals.balance)} and have raised {money(totals.raised)}.
	</p>
	<input type="search" bind:value={q} placeholder="Search sub-orgs" aria-label="Search sub-orgs" autocomplete="off" />
</div>
{#if shown.length}
	<div class="scroll">
		<table class="subs">
			<thead>
				<tr>
					{@render head('name', 'Organization')}
					<th>Tags</th>
					{@render head('team', 'Team')}
					{@render head('balance', 'Balance')}
					{@render head('raised', 'Raised')}
					{#if nested}{@render head('subs', 'Sub-org balance')}{/if}
				</tr>
			</thead>
			<tbody>
				{#each shown as { n, depth, open } (n.id)}
					<tr>
						<td><div class="name" style:--depth={depth}>
							{#if n.kids.length && !needle}
								<button type="button" class="expand" aria-expanded={open} aria-label="{open ? 'Hide' : 'Show'} {n.name}'s sub-orgs" onclick={() => toggle(n.id)}>
									<ChevronRight size={14} />
								</button>
							{:else}
								<span class="expand" aria-hidden="true"></span>
							{/if}
							<a class="org" href="/org/{n.slug}">
								{#if n.logo}<img class="logo" src={img(n.logo)} alt="" width="24" height="24" loading="lazy" />{:else}<span class="logo" aria-hidden="true">{n.name.charAt(0)}</span>{/if}{n.name}
							</a>
						</div></td>
						<td class="muted">{n.tags.join(', ')}</td>
						<td class="num">{count(n.team)}</td>
						<td class="num">{n.balance_cents === null ? '' : money(n.balance_cents)}</td>
						<td class="num">{n.total_raised_cents === null ? '' : money(n.total_raised_cents)}</td>
						{#if nested}
							<td class="num" title={n.below ? `${count(n.below)} sub-orgs` : undefined}>{n.below ? money(n.subBalance) : ''}</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">No sub-orgs match.</p>
{/if}

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		margin-bottom: 0.75rem;
	}
	.top p {
		margin: 0;
	}
	input {
		width: 16rem;
		max-width: 100%;
		box-sizing: border-box;
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		font: inherit;
		background: var(--surface);
		color: var(--text);
	}
	td {
		vertical-align: middle;
	}
	.sort {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding-left: calc(var(--depth) * 1.5rem);
	}
	.expand {
		display: inline-grid;
		place-items: center;
		flex-shrink: 0;
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: 0;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	span.expand {
		cursor: default;
	}
	.expand :global(svg) {
		transition: transform 0.15s;
	}
	.expand[aria-expanded='true'] :global(svg) {
		transform: rotate(90deg);
	}
	.org {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		white-space: nowrap;
	}
	img {
		flex-shrink: 0;
		border-radius: 5px;
		object-fit: cover;
	}
	span.logo {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		box-sizing: border-box;
		width: 24px;
		height: 24px;
		border: 1px solid var(--border-strong);
		border-radius: 5px;
		color: var(--muted);
		font-size: var(--fs-xs);
		font-weight: 600;
	}
</style>

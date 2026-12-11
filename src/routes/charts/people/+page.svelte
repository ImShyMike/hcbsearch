<script lang="ts">
	// Organizations linked by the people on both their teams, and where one person's money went.
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { keepInUrl, urlInt } from '#lib/url-state.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import ChartFind from '#lib/components/ChartFind.svelte';
	import { Faces } from '#lib/faces.svelte.ts';
	import PersonFlow from '#lib/components/PersonFlow.svelte';
	import { onMount, untrack } from 'svelte';
	import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force';
	import { select } from 'd3-selection';
	import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
	import { count, money } from '#lib/format.ts';
	import { isDark } from '#lib/theme.svelte.ts';

	let { data } = $props();

	type Node = SimulationNodeDatum & { i: number; slug: string; name: string; team: number; shared: number; r: number };
	type Link = { source: Node; target: Node; people: number };

	const { orgs, people, who } = untrack(() => data);
	const all: Node[] = orgs.map((o, i) => ({ ...o, i, shared: 0, r: 2 }));
	const biggestTeam = Math.max(...people.map((p) => p.length));

	// People on lots of teams are mostly Hack Club staff, and they tie everything into one knot.
	let maxTeams = $state(untrack(() => urlInt('teams', 2, biggestTeam, 12)));
	// One person on two small teams is most of the links, and they scatter into a ring of pairs.
	let minPeople = $state(urlInt('link', 1, 6, 2));
	let nodes: Node[] = [];
	let links: Link[] = [];
	let byNode = new Map<Node, { node: Node; people: number }[]>();
	let shown = $state({ orgs: 0, people: 0, links: 0 });

	function build(limit: number, least: number) {
		const pairs = new Map<number, number>();
		for (const n of all) n.shared = 0;
		for (const teams of people) {
			if (teams.length > limit) continue;
			for (const t of teams) all[t].shared++;
			for (let a = 0; a < teams.length; a++)
				for (let b = a + 1; b < teams.length; b++) {
					const key = teams[a] * 100_000 + teams[b];
					pairs.set(key, (pairs.get(key) ?? 0) + 1);
				}
		}
		links = [...pairs].filter(([, p]) => p >= least).map(([key, p]) => ({ source: all[Math.floor(key / 100_000)], target: all[key % 100_000], people: p }));
		const linked = new Set(links.flatMap((l) => [l.source, l.target]));
		const kept = new Set([...pairs].filter(([, p]) => p >= least).map(([k]) => k));
		// People behind at least one link that's shown.
		let counted = 0;
		for (const teams of people) {
			if (teams.length > limit) continue;
			if (teams.some((a, i) => teams.slice(i + 1).some((b) => kept.has(a * 100_000 + b)))) counted++;
		}
		nodes = all.filter((n) => linked.has(n));
		const most = Math.max(1, ...nodes.map((n) => n.shared));
		for (const n of nodes) n.r = 2 + 16 * Math.sqrt(n.shared / most);
		byNode = new Map();
		for (const l of links) {
			for (const [a, b] of [
				[l.source, l.target],
				[l.target, l.source]
			]) {
				const list = byNode.get(a) ?? [];
				list.push({ node: b, people: l.people });
				byNode.set(a, list);
			}
		}
		for (const list of byNode.values()) list.sort((a, b) => b.people - a.people);
		shown = { orgs: nodes.length, people: counted, links: links.length };
	}
	build(untrack(() => maxTeams), untrack(() => minPeople));

	let selected = $state.raw<Node | null>(untrack(() => (data.user ? null : (all.find((n) => n.slug === page.url.searchParams.get('org')) ?? null))));
	let hovered = $state.raw<Node | null>(null);
	let settling = $state(true);
	const partners = $derived(selected ? (byNode.get(selected) ?? []) : []);
	const lit = $derived(new Set(partners.map((p) => p.node)));
	const named = $derived(new Set(partners.slice(0, 12).map((p) => p.node)));
	let ranked = $state.raw<Node[]>([]);
	const biggest = $derived(ranked.slice(0, 12));
	const rank = () => (ranked = [...nodes].sort((a, b) => b.shared - a.shared));
	rank();

	// The selected org's people who are on other teams too.
	const linkers = $derived.by(() => {
		if (!selected) return [];
		const list: { id: string; name: string; teams: number }[] = [];
		people.forEach((teams, p) => {
			if (teams.length <= maxTeams && teams.includes(selected!.i)) list.push({ ...who[p], teams: teams.length });
		});
		return list.sort((a, b) => b.teams - a.teams || a.name.localeCompare(b.name));
	});

	// A person picked in the search: their orgs light up here, and their money shows under the network.
	const person = $derived(data.user && data.money ? { user: data.user, money: data.money } : null);
	const idOf = $derived(
		new Map([
			...(data.money?.teams ?? []).map((t) => [t.slug, t.id] as const),
			...(data.money?.moves ?? []).flatMap((m) => (m.org_slug ? [[m.org_slug, m.org_id] as const] : []))
		])
	);
	let theirs = $state.raw(new Set<Node>());
	/** Only this org's money in the flow chart (an org id). */
	let flowOrg = $state<string | null>(null);
	const markTheirs = () => (theirs = new Set(nodes.filter((n) => idOf.has(n.slug))));
	// Their teams, the ones they moved the most money out of first.
	const teams = $derived.by(() => {
		if (!person) return [];
		const out = new Map<string, number>();
		for (const m of person.money.moves) out.set(m.org_id, (out.get(m.org_id) ?? 0) + m.amount);
		return person.money.teams.map((t) => ({ ...t, out: out.get(t.id) ?? 0 })).sort((a, b) => b.out - a.out || a.name.localeCompare(b.name));
	});
	let allTeams = $state(false);
	/** The money flow chart, over the network. */
	let flowOpen = $state(false);
	let flowW = $state(0);
	let flowH = $state(0);
	const moved = $derived(person ? person.money.moves.reduce((n, m) => n + m.amount, 0) : 0);
	const movedFrom = $derived(person ? new Set(person.money.moves.map((m) => m.org_id)).size : 0);
	// The org a shared link narrows the money panel to. The panel only picks it up in the browser, so link previews read the link.
	const sharedOnly = $derived.by(() => {
		const slug = page.url.searchParams.get('only');
		const mine = slug && person ? person.money.moves.filter((m) => m.org_slug === slug) : [];
		return slug && mine.length ? { slug, name: mine[0].org_name ?? slug, moved: mine.reduce((n, m) => n + m.amount, 0) } : null;
	});
	let ready = false;
	$effect(() => {
		void idOf;
		untrack(() => {
			markTheirs();
			flowOrg = null;
			allTeams = false;
			flowOpen = false;
			if (data.user) selected = null;
			touched = false;
			if (ready) fit();
			draw();
		});
	});
	$effect(() => {
		void flowOrg;
		draw();
	});

	// Photos and logos for the rows on screen (the network only has names).
	const faces = new Faces();
	$effect(() => {
		faces.need(
			linkers.slice(0, 30).map((p) => p.id),
			[...(selected ? [selected.slug] : []), ...partners.slice(0, 20).map((p) => p.node.slug), ...biggest.map((n) => n.slug)]
		);
	});

	const goPerson = (id: string) => goto(`/charts/people?u=${encodeURIComponent(id)}`, { reset: false });
	const leavePerson = () => goto('/charts/people', { reset: false });

	const flags = $derived.by(() => {
		if (!person) return [];
		const f = person.money.flags;
		const q = (s: string) => `/?q=${encodeURIComponent(`user:${person.user.id} ${s}`)}`;
		return [
			{ label: 'Card transactions missing a receipt', n: f.missing, amount: f.missing_amount, href: q('is:missing-receipt') },
			{ label: 'Card grants they gave to themselves', n: f.self_grants, amount: f.self_grant_amount },
			{ label: 'Payments to a payee with their name', n: f.self_pay, amount: f.self_pay_amount },
			{ label: 'Declined card transactions', n: f.declined, amount: f.declined_amount, href: q('is:never-settled') },
			{ label: 'Card refunds', n: f.refunds, amount: f.refund_amount, href: q('type:card_charge is:income') }
		];
	});

	let wrap: HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let ctx: CanvasRenderingContext2D;
	let width = 0;
	let height = 0;
	let transform: ZoomTransform = zoomIdentity;
	let zoomer: ZoomBehavior<HTMLCanvasElement, unknown>;
	let sim: Simulation<Node, undefined>;
	let touched = false;
	let frame = 0;
	let still = false;

	let colors = { edge: '', node: '', nodeDim: '', lit: '', ring: '', halo: '', label: '', ink: '' };
	function readColors() {
		const probe = document.createElement('i');
		wrap.append(probe);
		const get = (token: string) => {
			probe.style.color = `var(${token})`;
			return getComputedStyle(probe).color;
		};
		colors = {
			edge: get('--muted'),
			node: get('--graph-node'),
			nodeDim: get('--graph-node-dim'),
			lit: get('--accent'),
			ring: get('--on-accent'),
			halo: get('--bg'),
			label: get('--text'),
			ink: get('--accent-ink')
		};
		probe.remove();
	}

	function draw() {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			paint();
		});
	}

	function paint() {
		if (!ctx) return;
		const dpr = devicePixelRatio || 1;
		const k = transform.k;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);
		ctx.translate(transform.x, transform.y);
		ctx.scale(k, k);

		// One stroke per width, so tens of thousands of links stay cheap.
		for (const [min, max, w] of [
			[1, 2, 0.4],
			[2, 4, 1],
			[4, Infinity, 2]
		]) {
			ctx.beginPath();
			for (const l of links) {
				if (l.people < min || l.people >= max) continue;
				if (selected && (l.source === selected || l.target === selected)) continue;
				ctx.moveTo(l.source.x!, l.source.y!);
				ctx.lineTo(l.target.x!, l.target.y!);
			}
			ctx.strokeStyle = colors.edge;
			ctx.globalAlpha = selected || person ? 0.04 : 0.14;
			ctx.lineWidth = w / k;
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
		if (person) {
			ctx.beginPath();
			for (const l of links) {
				if (!theirs.has(l.source) || !theirs.has(l.target)) continue;
				ctx.moveTo(l.source.x!, l.source.y!);
				ctx.lineTo(l.target.x!, l.target.y!);
			}
			ctx.strokeStyle = colors.ink;
			ctx.globalAlpha = 0.5;
			ctx.lineWidth = 1.5 / k;
			ctx.stroke();
			ctx.globalAlpha = 1;
		}
		if (selected) {
			for (const p of partners) {
				ctx.beginPath();
				ctx.moveTo(selected.x!, selected.y!);
				ctx.lineTo(p.node.x!, p.node.y!);
				ctx.strokeStyle = colors.ink;
				ctx.globalAlpha = 0.5;
				ctx.lineWidth = Math.min(4, 0.7 + p.people / 2) / k;
				ctx.stroke();
			}
			ctx.globalAlpha = 1;
		}

		for (const n of nodes) {
			const on = person ? theirs.has(n) : n === selected || lit.has(n);
			ctx.beginPath();
			ctx.arc(n.x!, n.y!, n.r, 0, Math.PI * 2);
			ctx.fillStyle = on ? colors.lit : selected || person ? colors.nodeDim : colors.node;
			ctx.fill();
			if (n === selected || n === hovered || (flowOrg && idOf.get(n.slug) === flowOrg)) {
				ctx.lineWidth = 2 / k;
				ctx.strokeStyle = colors.ring;
				ctx.stroke();
			}
		}

		ctx.font = `${12 / k}px system-ui, sans-serif`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		ctx.lineJoin = 'round';
		for (const n of nodes) {
			const show = person
				? theirs.has(n) || n === hovered
				: selected
					? n === selected || n === hovered || named.has(n)
					: n === hovered || n.r * k >= 9;
			if (!show) continue;
			const y = n.y! + n.r + 3 / k;
			ctx.lineWidth = 3 / k;
			ctx.strokeStyle = colors.halo;
			ctx.globalAlpha = 0.9;
			ctx.strokeText(n.name, n.x!, y);
			ctx.globalAlpha = 1;
			ctx.fillStyle = (person ? theirs.has(n) : n === selected || lit.has(n)) ? colors.ink : colors.label;
			ctx.fillText(n.name, n.x!, y);
		}
	}

	function resize() {
		const dpr = devicePixelRatio || 1;
		width = wrap.clientWidth;
		height = wrap.clientHeight;
		canvas.width = width * dpr;
		canvas.height = height * dpr;
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		draw();
	}

	/** Zooms to the picked person's orgs, or to everything. */
	function fit() {
		const list = person && theirs.size ? [...theirs] : nodes;
		if (!list.length) return;
		let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const n of list) {
			x0 = Math.min(x0, n.x! - n.r);
			y0 = Math.min(y0, n.y! - n.r);
			x1 = Math.max(x1, n.x! + n.r);
			y1 = Math.max(y1, n.y! + n.r);
		}
		const k = Math.min(3, 0.92 * Math.min(width / Math.max(120, x1 - x0), height / Math.max(120, y1 - y0)));
		select(canvas).call(zoomer.transform, zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
	}

	function choose(n: Node | null, center = false) {
		// With a person picked, their orgs pick which money the flow chart shows.
		if (person && (!n || theirs.has(n))) {
			const id = n ? (idOf.get(n.slug) ?? null) : null;
			flowOrg = flowOrg === id ? null : id;
			return;
		}
		if (person) leavePerson();
		selected = n;
		if (n && center) {
			const k = Math.max(transform.k, 1.2);
			select(canvas).call(zoomer.transform, zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-n.x!, -n.y!));
		}
		draw();
	}

	function nodeAt(e: MouseEvent) {
		const rect = canvas.getBoundingClientRect();
		const [x, y] = transform.invert([e.clientX - rect.left, e.clientY - rect.top]);
		const n = sim.find(x, y, 30);
		if (!n) return null;
		return Math.hypot(n.x! - x, n.y! - y) <= n.r + 4 / transform.k ? n : null;
	}

	function start() {
		sim?.stop();
		settling = true;
		touched = false;
		sim = forceSimulation(nodes)
			.force('link', forceLink<Node, Link>(links).distance((l) => 14 + l.source.r + l.target.r).strength((l) => Math.min(1, 0.15 + l.people / 8)))
			.force('charge', forceManyBody<Node>().strength(-24).distanceMax(500))
			.force('x', forceX<Node>().strength(0.05))
			.force('y', forceY<Node>().strength(0.05))
			.force('collide', forceCollide<Node>((n) => n.r + 1.5))
			.on('tick', () => {
				if (still) return;
				if (!touched && sim.alpha() > 0.05) fit();
				draw();
			})
			.on('end', () => {
				settling = false;
				if (!touched) fit();
				draw();
			});
	}

	let rebuildTimer = 0;
	function rebuild() {
		clearTimeout(rebuildTimer);
		rebuildTimer = window.setTimeout(() => {
			build(maxTeams, minPeople);
			rank();
			markTheirs();
			if (selected && !nodes.includes(selected)) selected = null;
			start();
		}, 200);
	}

	$effect(() => {
		isDark();
		readColors();
		draw();
	});

	/** The chart and its side panel over the whole screen. */
	let big = $state(false);
	let restored = $state(false);
	$effect(() => {
		const slugOf = new Map([...idOf].map(([slug, id]) => [id, slug]));
		const state = {
			org: selected && !person ? selected.slug : null,
			only: person && flowOrg ? (slugOf.get(flowOrg) ?? null) : null,
			flow: !!person && flowOpen,
			big,
			teams: maxTeams === 12 ? null : maxTeams,
			link: minPeople === 2 ? null : minPeople
		};
		if (restored) untrack(() => keepInUrl(state));
	});
	function toggleBig() {
		big = !big;
		// Once the canvas has its new size.
		setTimeout(() => {
			if (!touched) fit();
		}, 60);
	}
	$effect(() => {
		document.documentElement.style.overflow = big ? 'hidden' : '';
		return () => {
			document.documentElement.style.overflow = '';
		};
	});

	onMount(() => {
		ctx = canvas.getContext('2d')!;
		const observer = new ResizeObserver(resize);
		observer.observe(wrap);
		resize();
		zoomer = zoom<HTMLCanvasElement, unknown>()
			.scaleExtent([0.05, 12])
			.on('zoom', (e) => {
				transform = e.transform;
				if (e.sourceEvent) touched = true;
				draw();
			});
		select(canvas).call(zoomer);
		still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		// What a shared link had open, after the reset that picking a person does.
		const q = page.url.searchParams;
		if (person) {
			flowOrg = idOf.get(q.get('only') ?? '') ?? null;
			flowOpen = q.has('flow');
		}
		big = q.has('big');
		ready = true;
		restored = true;
		start();
		return () => {
			sim.stop();
			observer.disconnect();
			cancelAnimationFrame(frame);
			clearTimeout(rebuildTimer);
		};
	});
</script>

<Meta
	title={person
		? `${person.user.full_name ?? 'Someone'}'s money${sharedOnly ? ` from ${sharedOnly.name}` : ''}`
		: selected
			? `${selected.name} on the people chart`
			: 'People across orgs'}
	description={person
		? sharedOnly
			? `Where ${person.user.full_name ?? 'their'}'s money from ${sharedOnly.name} went: ${money(sharedOnly.moved)} spent or sent on HCB.`
			: `Where ${person.user.full_name ?? 'their'}'s money went: ${money(moved)} spent or sent from ${count(movedFrom)} ${movedFrom === 1 ? 'org' : 'orgs'} on HCB.`
		: "Organizations on HCB linked by the people on both their teams, and where one person's money went."}
	image={person ? `/og/people/${person.user.id}${sharedOnly ? `/${sharedOnly.slug}` : ''}` : selected ? `/og/org/${selected.slug}` : '/og/page/people'}
	index={!data.user}
	keep={sharedOnly ? ['u', 'only'] : ['u', 'org']}
/>

{#snippet face(src: string | null | undefined, name: string, kind: 'org' | 'user')}
	<!-- Holds its size while the picture loads, so the row doesn't move when it arrives. -->
	<span class="face">{#if src !== undefined}<Avatar {src} {name} {kind} />{/if}</span>
{/snippet}

<svelte:window
	onkeydown={(e) => {
		if (e.key !== 'Escape') return;
		if (flowOpen) flowOpen = false;
		else if (big) toggleBig();
	}}
/>

<PageHeader
	title="People across orgs"
	figures={[
		{ label: 'Orgs linked', value: count(shown.orgs) },
		{ label: 'People on more than one team', value: count(shown.people) },
		{ label: 'Links', value: count(shown.links) }
	]}
>
	<p class="lede">Orgs linked by the people on both their teams. Find a person to see their orgs and where their money went.</p>
</PageHeader>

<ChartTabs />
<div class="layout" class:big>
	<aside>
		
		<ChartFind
			orgs={ranked.map((n) => ({ i: n.i, slug: n.slug, name: n.name, detail: `${count(n.shared)} shared` }))}
			logos={faces.orgs}
			onneed={(slugs) => faces.need([], slugs)}
			onorg={(i) => choose(all[i], true)}
			onperson={goPerson}
		/>

		{#if person}
			<h2 class="who">
				<a href="/user/{person.user.id}"><Avatar src={person.user.photo} name={person.user.full_name ?? ''} kind="user" size={26} label={person.user.full_name ?? 'No name'} /></a>
			</h2>
			<p class="muted">
				Spent or sent {money(moved)} from {count(movedFrom)} {movedFrom === 1 ? 'org' : 'orgs'}{#if person.money.grantsIn.n}, and got {count(person.money.grantsIn.n)}
					card grants worth {money(person.money.grantsIn.given)}{/if}.
				<button type="button" class="link" onclick={() => (flowOpen = true)}>Where it went</button>
			</p>
			<h3>On {count(teams.length)} {teams.length === 1 ? 'team' : 'teams'}</h3>
			<ol class="list">
				{#each allTeams ? teams : teams.slice(0, 10) as t (t.id)}
					<li>
						{@render face(t.logo, t.name, 'org')}
						<button type="button" class:on={flowOrg === t.id} onclick={() => (flowOrg = flowOrg === t.id ? null : t.id)}>{t.name}</button>
						<span class="n">{t.out ? money(t.out) : 'nothing'}</span>
					</li>
				{/each}
			</ol>
			{#if teams.length > 10}
				<button type="button" class="link small" onclick={() => (allTeams = !allTeams)}>{allTeams ? 'Show fewer' : `Show all ${teams.length}`}</button>
			{/if}
			<p class="muted">Click one of their orgs, here or in the network, to see only its money.</p>
			<h3>Worth a look</h3>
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
			<button type="button" class="clear" onclick={leavePerson}>Clear</button>
		{:else}
			{#if selected}
				<h2 class="who">
					<a href="/org/{selected.slug}"
						>{#if faces.orgs[selected.slug] !== undefined}<Avatar src={faces.orgs[selected.slug]} name={selected.name} kind="org" size={26} label={selected.name} />{:else}<span
								class="face big"
							></span>{selected.name}{/if}</a
					>
				</h2>
				<p class="muted">
					{count(selected.shared)} of its {count(selected.team)} team members are on other teams too, linking it to {count(partners.length)} orgs.
				</p>
				<h3>Linked orgs</h3>
				<ol class="list">
					{#each partners.slice(0, 20) as p (p.node.i)}
						<li>
							{@render face(faces.orgs[p.node.slug], p.node.name, 'org')}
							<button type="button" onclick={() => choose(p.node, true)}>{p.node.name}</button>
							<span class="n">{count(p.people)} {p.people === 1 ? 'person' : 'people'}</span>
						</li>
					{/each}
				</ol>
				{#if partners.length > 20}<p class="muted">and {count(partners.length - 20)} more</p>{/if}
				<h3>People linking it</h3>
				<ol class="list">
					{#each linkers.slice(0, 30) as p (p.id)}
						<li>
							{@render face(faces.users[p.id], p.name, 'user')}
							<button type="button" onclick={() => goPerson(p.id)}>{p.name}</button>
							<span class="n">{count(p.teams)} teams</span>
						</li>
					{/each}
				</ol>
				{#if linkers.length > 30}<p class="muted">and {count(linkers.length - 30)} more</p>{/if}
				<p class="muted">Click a person to see where their money went.</p>
				<button type="button" class="clear" onclick={() => choose(null)}>Clear</button>
			{:else}
				
				<h2>Most people shared</h2>
				<ol class="list">
					{#each biggest as n (n.i)}
						<li>
							{@render face(faces.orgs[n.slug], n.name, 'org')}
							<button type="button" onclick={() => choose(n, true)}>{n.name}</button>
							<span class="n">{count(n.shared)}</span>
						</li>
					{/each}
				</ol>
			{/if}
		{/if}

		<label class="limit">
			<span>Leave out people on more than <strong>{maxTeams}</strong> teams</span>
			<input type="range" min="2" max={biggestTeam} bind:value={maxTeams} onchange={rebuild} />
		</label>
		<label class="limit">
			<span>Only link orgs with at least <strong>{minPeople}</strong> {minPeople === 1 ? 'person' : 'people'} in common</span>
			<input type="range" min="1" max="6" bind:value={minPeople} onchange={rebuild} />
		</label>
		<p class="muted key">Thicker lines are orgs with more people in common.</p>
	</aside>

	<div class="canvas" bind:this={wrap}>
		<canvas
			bind:this={canvas}
			class:pointer={hovered}
			onmousemove={(e) => {
				const n = nodeAt(e);
				if (n !== hovered) {
					hovered = n;
					draw();
				}
			}}
			onmouseleave={() => {
				hovered = null;
				draw();
			}}
			onclick={(e) => choose(nodeAt(e))}
		></canvas>
		{#if hovered}<p class="hover">{hovered.name} · {count(hovered.shared)} shared of {count(hovered.team)}</p>{/if}
		{#if settling}<p class="settling">Laying out…</p>{/if}
		<div class="tools">
			{#if person && !flowOpen}<button type="button" class="tool" onclick={() => (flowOpen = true)}>Where the money went</button>{/if}
			<button type="button" class="tool" onclick={toggleBig}
				>{#if big}<Minimize2 size={14} aria-hidden="true" />Close{:else}<Maximize2 size={14} aria-hidden="true" />Expand{/if}</button
			>
		</div>
		<button type="button" class="tool fit" onclick={() => fit()}>Fit</button>
		{#if person && flowOpen}
			<div class="flow" role="dialog" aria-label="Where {person.user.full_name ?? 'their'}'s money went">
				<div class="flow-head">
					<div>
						<h2>Where {person.user.full_name ?? 'their'}'s money went</h2>
						<p class="muted">
							{#if flowOrg}
								Only {teams.find((t) => t.id === flowOrg)?.name ?? person.money.moves.find((m) => m.org_id === flowOrg)?.org_name ?? 'one org'}.
								<button type="button" class="link" onclick={() => (flowOrg = null)}>Show every org</button>
							{:else}
								A card transaction is the cardholder's, a reimbursement is the person paid back, and a payment is whoever sent it. Money coming in isn't
								counted.
							{/if}
						</p>
					</div>
					<div class="flow-tools">
						<button type="button" class="tool" onclick={toggleBig}
							>{#if big}<Minimize2 size={14} aria-hidden="true" />Shrink{:else}<Maximize2 size={14} aria-hidden="true" />Expand{/if}</button
						>
						<button type="button" class="tool" onclick={() => (flowOpen = false)}>Close</button>
					</div>
				</div>
				<!-- Drawn at the space's own size, so it fills the panel at one pixel per unit. -->
				<div class="flow-body" bind:clientWidth={flowW} bind:clientHeight={flowH}>
					{#if flowW}<PersonFlow moves={person.money.moves} bind:org={flowOrg} width={Math.max(640, flowW - 8)} height={Math.max(420, flowH - 8)} />{/if}
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: 300px 1fr;
		gap: 1rem;
		height: 680px;
		margin-top: 1rem;
	}
	/* Expanded: the chart and its side panel cover the screen. */
	.layout.big {
		position: fixed;
		inset: 0;
		z-index: 200;
		height: auto;
		margin: 0;
		padding: 1rem;
		background: var(--bg);
	}
	.lede {
		color: var(--muted);
		margin: 0.6rem 0 0;
	}
	/* The padding keeps focus rings inside the scroll box, which would clip them. */
	aside {
		overflow-y: auto;
		padding: 4px 0.25rem 4px 4px;
		margin: -4px 0 0 -4px;
	}
	h2 {
		font-size: 1rem;
		margin: 1.1rem 0 0.4rem;
	}
	.muted {
		color: var(--muted);
		font-size: 0.85rem;
		margin: 0.3rem 0;
	}
	.key {
		margin-top: 1.25rem;
	}
	.limit {
		display: grid;
		gap: 0.3rem;
		margin: 0.8rem 0 0.2rem;
		font-size: 0.85rem;
	}
	.limit input {
		accent-color: var(--accent-ink);
	}
	h3 {
		font-size: 0.85rem;
		margin: 1rem 0 0.2rem;
	}
	.who {
		margin-top: 1rem;
	}
	.who a {
		color: var(--text);
		text-decoration: none;
	}
	.who a:hover {
		text-decoration: underline;
	}
	.list button.on {
		font-weight: 600;
	}
	.small {
		font-size: 0.82rem;
	}
	.flags {
		width: 100%;
		font-size: 0.82rem;
		border-collapse: collapse;
		margin-bottom: 0.8rem;
	}
	.flags td {
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--border);
	}
	.flags td.num {
		padding-left: 0.5rem;
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.flags tr.zero td {
		color: var(--muted);
	}
	.link {
		all: unset;
		cursor: pointer;
		color: var(--accent-ink);
		text-decoration: underline;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0.4rem 0;
		font-size: 0.88rem;
	}
	.list li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--border);
	}
	.list button {
		all: unset;
		cursor: pointer;
		color: var(--accent-ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.list button:hover {
		text-decoration: underline;
	}
	.list button:focus-visible {
		outline: 2px solid var(--accent-ink);
		outline-offset: 2px;
	}
	.face {
		display: inline-flex;
		flex: none;
		width: 18px;
		height: 18px;
		align-items: center;
		justify-content: center;
	}
	/* The slot already spaces it from the name. */
	.face :global(.avatar) {
		margin-right: 0;
	}
	.face.big {
		width: 26px;
		height: 26px;
		margin-right: 0.3em;
		vertical-align: middle;
	}
	/* The box hugs the capital letters, so the row centers the picture on them whatever the font.
	   Equal padding keeps that center and leaves room for descenders inside the clipped box. */
	.list button {
		min-width: 0;
		text-box: trim-both cap alphabetic;
		padding-block: 0.3em;
	}
	.n {
		margin-left: auto;
		padding-left: 0.5rem;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.clear,
	.tool {
		font: inherit;
		font-size: 0.85rem;
		padding: 0.3rem 0.8rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.canvas {
		position: relative;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: var(--bg);
		overflow: hidden;
	}
	canvas {
		display: block;
		cursor: grab;
	}
	canvas.pointer {
		cursor: pointer;
	}
	.hover,
	.settling {
		position: absolute;
		left: 0.75rem;
		margin: 0;
		font-size: 0.85rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 6px;
		padding: 0.25rem 0.55rem;
		pointer-events: none;
	}
	.hover {
		top: 0.75rem;
	}
	.settling {
		bottom: 0.75rem;
		color: var(--muted);
	}
	.tools {
		position: absolute;
		right: 0.75rem;
		top: 0.75rem;
		display: flex;
		gap: 0.4rem;
	}
	.fit {
		position: absolute;
		right: 0.75rem;
		bottom: 0.75rem;
	}
	.flow {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		background: var(--bg);
		padding: 0.9rem 1rem 1rem;
	}
	.flow-body {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}
	.flow-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.5rem;
	}
	.flow-tools {
		display: flex;
		gap: 0.4rem;
		flex-shrink: 0;
	}
	.flow-head h2 {
		margin: 0 0 0.2rem;
		font-size: 1.05rem;
	}
	.flow-head .muted {
		margin: 0;
	}
	@media (max-width: 760px) {
		.layout {
			grid-template-columns: 1fr;
			height: auto;
		}
		.canvas {
			height: 70vh;
		}
	}
	.tool {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}
</style>

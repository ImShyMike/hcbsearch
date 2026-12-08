<script lang="ts">
	// Organizations linked by the people on both their teams.
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import { onMount, untrack } from 'svelte';
	import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationNodeDatum } from 'd3-force';
	import { select } from 'd3-selection';
	import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
	import { count } from '#lib/format.ts';
	import { isDark } from '#lib/theme.svelte.ts';

	let { data } = $props();

	type Node = SimulationNodeDatum & { i: number; slug: string; name: string; team: number; shared: number; r: number };
	type Link = { source: Node; target: Node; people: number };

	const { orgs, people } = untrack(() => data);
	const all: Node[] = orgs.map((o, i) => ({ ...o, i, shared: 0, r: 2 }));
	const biggestTeam = Math.max(...people.map((p) => p.length));

	// People on lots of teams are mostly Hack Club staff, and they tie everything into one knot.
	let maxTeams = $state(12);
	// One person on two small teams is most of the links, and they scatter into a ring of pairs.
	let minPeople = $state(2);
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

	let selected = $state.raw<Node | null>(null);
	let hovered = $state.raw<Node | null>(null);
	let query = $state('');
	let settling = $state(true);
	const partners = $derived(selected ? (byNode.get(selected) ?? []) : []);
	const lit = $derived(new Set(partners.map((p) => p.node)));
	const named = $derived(new Set(partners.slice(0, 12).map((p) => p.node)));
	let ranked = $state.raw<Node[]>([]);
	const biggest = $derived(ranked.slice(0, 12));
	const rank = () => (ranked = [...nodes].sort((a, b) => b.shared - a.shared));
	rank();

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
			ctx.globalAlpha = selected ? 0.04 : 0.14;
			ctx.lineWidth = w / k;
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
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
			const on = n === selected || lit.has(n);
			ctx.beginPath();
			ctx.arc(n.x!, n.y!, n.r, 0, Math.PI * 2);
			ctx.fillStyle = on ? colors.lit : selected ? colors.nodeDim : colors.node;
			ctx.fill();
			if (n === selected || n === hovered) {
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
			const show = selected ? n === selected || n === hovered || named.has(n) : n === hovered || n.r * k >= 9;
			if (!show) continue;
			const y = n.y! + n.r + 3 / k;
			ctx.lineWidth = 3 / k;
			ctx.strokeStyle = colors.halo;
			ctx.globalAlpha = 0.9;
			ctx.strokeText(n.name, n.x!, y);
			ctx.globalAlpha = 1;
			ctx.fillStyle = n === selected || lit.has(n) ? colors.ink : colors.label;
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

	function fit() {
		if (!nodes.length) return;
		let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const n of nodes) {
			x0 = Math.min(x0, n.x! - n.r);
			y0 = Math.min(y0, n.y! - n.r);
			x1 = Math.max(x1, n.x! + n.r);
			y1 = Math.max(y1, n.y! + n.r);
		}
		const k = 0.92 * Math.min(width / (x1 - x0), height / (y1 - y0));
		select(canvas).call(zoomer.transform, zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
	}

	function choose(n: Node | null, center = false) {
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

	function onSearch(e: Event) {
		e.preventDefault();
		const q = query.trim().toLowerCase();
		if (!q) return;
		const n = nodes.find((n) => n.name.toLowerCase() === q) ?? nodes.filter((n) => n.name.toLowerCase().includes(q)).sort((a, b) => b.shared - a.shared)[0];
		if (n) choose(n, true);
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
			if (selected && !nodes.includes(selected)) selected = null;
			start();
		}, 200);
	}

	$effect(() => {
		isDark();
		readColors();
		draw();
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
		start();
		return () => {
			sim.stop();
			observer.disconnect();
			cancelAnimationFrame(frame);
			clearTimeout(rebuildTimer);
		};
	});
</script>

<Meta title="People across orgs" description="Organizations on HCB linked by the people on both their teams." />

<ChartTabs />
<div class="layout">
	<aside>
		<h1>People across orgs</h1>
		<p class="muted">
			{count(shown.orgs)} orgs linked by {count(shown.people)} people who are on more than one of their teams. Bigger dots have more of these
			people.
		</p>
		<label class="limit">
			<span>Leave out people on more than <strong>{maxTeams}</strong> teams</span>
			<input type="range" min="2" max={biggestTeam} bind:value={maxTeams} onchange={rebuild} />
		</label>
		<label class="limit">
			<span>Only link orgs with at least <strong>{minPeople}</strong> {minPeople === 1 ? 'person' : 'people'} in common</span>
			<input type="range" min="1" max="6" bind:value={minPeople} onchange={rebuild} />
		</label>
		<form onsubmit={onSearch}>
			<input list="people-orgs" bind:value={query} placeholder="Find an org" aria-label="Find an org" />
			<datalist id="people-orgs">
				{#each ranked as n (n.i)}<option value={n.name}></option>{/each}
			</datalist>
		</form>

		{#if selected}
			<h2><a href="/org/{selected.slug}">{selected.name}</a></h2>
			<p class="muted">
				{count(selected.shared)} of its {count(selected.team)} team members are on other teams too, linking it to {count(partners.length)} orgs.
			</p>
			<ol class="list">
				{#each partners.slice(0, 30) as p (p.node.i)}
					<li>
						<button type="button" onclick={() => choose(p.node, true)}>{p.node.name}</button>
						<span class="n">{count(p.people)} {p.people === 1 ? 'person' : 'people'}</span>
					</li>
				{/each}
			</ol>
			{#if partners.length > 30}<p class="muted">and {count(partners.length - 30)} more</p>{/if}
			<button type="button" class="clear" onclick={() => choose(null)}>Clear</button>
		{:else}
			<h2>Most people shared</h2>
			<ol class="list">
				{#each biggest as n (n.i)}
					<li>
						<button type="button" onclick={() => choose(n, true)}>{n.name}</button>
						<span class="n">{count(n.shared)}</span>
					</li>
				{/each}
			</ol>
		{/if}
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
		<button type="button" class="fit" onclick={() => fit()}>Fit</button>
	</div>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: 300px 1fr;
		gap: 1rem;
		height: calc(100dvh - 11rem);
		min-height: 480px;
	}
	aside {
		overflow-y: auto;
		padding-right: 0.25rem;
	}
	h1 {
		font-size: 1.25rem;
		margin: 0 0 0.4rem;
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
	form input {
		width: 100%;
		box-sizing: border-box;
		padding: 0.45rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		font: inherit;
		margin-top: 0.6rem;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0.4rem 0;
		font-size: 0.88rem;
	}
	.list li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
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
	.n {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.clear,
	.fit {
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
	.fit {
		position: absolute;
		right: 0.75rem;
		top: 0.75rem;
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
</style>

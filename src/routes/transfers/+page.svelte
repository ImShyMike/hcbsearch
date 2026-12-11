<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import ChartFind from '#lib/components/ChartFind.svelte';
	import ChartTabs from '#lib/components/ChartTabs.svelte';
	import { Faces } from '#lib/faces.svelte.ts';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import { onMount, untrack } from 'svelte';
	import {
		forceCollide,
		forceLink,
		forceManyBody,
		forceSimulation,
		forceX,
		forceY,
		type Simulation,
		type SimulationNodeDatum
	} from 'd3-force';
	import { select } from 'd3-selection';
	import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { keepInUrl } from '#lib/url-state.ts';
	import { count, money } from '#lib/format.ts';
	import { flows, radius, type GraphNode } from '#lib/graph.ts';
	import { isDark } from '#lib/theme.svelte.ts';

	let { data } = $props();

	type Node = GraphNode & SimulationNodeDatum & { r: number; total: number };
	type Link = { source: Node; target: Node; amount: number; count: number };

	// The page's data never changes after load, so this is built once.
	const { nodes: orgs, edges } = untrack(() => data);
	const flow = flows(edges);
	const maxTotal = Math.max(...[...flow.values()].map((f) => f.sent + f.received));
	const nodes: Node[] = orgs.map((n) => {
		const f = flow.get(n.id);
		const total = f ? f.sent + f.received : 0;
		return { ...n, total, r: radius(total, maxTotal) };
	});
	const byId = new Map(nodes.map((n) => [n.id, n]));
	const bySlug = new Map(nodes.map((n) => [n.slug, n]));
	// What a shared link is about, from the address, so link previews see it before any script runs.
	const shareOrg = $derived(bySlug.get(page.url.searchParams.get('org') ?? '') ?? null);
	const shareWho = $derived(page.url.searchParams.get('u') === data.who?.id ? data.who : null);
	const links: Link[] = edges
		.filter((e) => byId.has(e.source) && byId.has(e.target))
		.map((e) => ({ source: byId.get(e.source)!, target: byId.get(e.target)!, amount: e.amount, count: e.count }));
	const transfers = edges.reduce((sum, e) => sum + e.count, 0);
	const biggest = [...nodes].sort((a, b) => b.total - a.total).slice(0, 10);

	// Raw, so they stay the same objects the simulation and links hold.
	let selected = $state.raw<Node | null>(null);
	let hovered = $state.raw<Node | null>(null);
	let settling = $state(true);

	// A person picked in the search box: the transfers they made light up, along with their orgs.
	type Person = {
		user: { id: string; full_name: string | null; photo: string | null };
		edges: { source: string; target: string; amount: number; count: number }[];
		orgs: { id: string; slug: string; name: string; logo: string | null; team: boolean }[];
	};
	let person = $state.raw<Person | null>(null);
	let personLoading = $state(false);
	const personLinks = $derived(
		(person?.edges ?? [])
			.filter((e) => byId.has(e.source) && byId.has(e.target))
			.map((e) => ({ source: byId.get(e.source)!, target: byId.get(e.target)!, amount: e.amount, count: e.count }))
	);
	const personNodes = $derived(
		new Set([...personLinks.flatMap((l) => [l.source, l.target]), ...(person?.orgs ?? []).flatMap((o) => byId.get(o.id) ?? [])])
	);
	const personNamed = $derived(new Set(personLinks.slice(0, 8).flatMap((l) => [l.source, l.target])));
	const personMoved = $derived(personLinks.reduce((n, l) => n + l.amount, 0));
	const personTransfers = $derived(personLinks.reduce((n, l) => n + l.count, 0));
	const personTeams = $derived((person?.orgs ?? []).filter((o) => o.team));

	// Logos for the search box and the lists, as rows show up.
	const faces = new Faces();
	const ranked = [...nodes]
		.map((n, i) => ({ n, i }))
		.sort((a, b) => b.n.total - a.n.total)
		.map(({ n, i }) => ({ i, slug: n.slug, name: n.name, detail: money(n.total) }));
	$effect(() => {
		faces.need(
			[],
			personLinks.slice(0, 25).flatMap((l) => [l.source.slug, l.target.slug])
		);
	});

	let personAsk: AbortController | undefined;
	async function loadPerson(id: string | null) {
		personAsk?.abort();
		const url = new URL(page.url.href);
		url.searchParams.delete('org');
		if (id) url.searchParams.set('u', id);
		else url.searchParams.delete('u');
		replaceState(url, {});
		selected = null;
		if (!id) {
			person = null;
			personLoading = false;
			draw();
			return;
		}
		personLoading = true;
		const ask = (personAsk = new AbortController());
		try {
			const res = await fetch(`/api/person-transfers?u=${encodeURIComponent(id)}`, { signal: ask.signal });
			person = res.ok ? await res.json() : null;
		} catch {
			if (ask.signal.aborted) return;
			person = null;
		}
		personLoading = false;
		touched = false;
		view();
		draw();
	}

	const selectedFlow = $derived(selected ? flow.get(selected.id) : undefined);
	const neighbors = $derived(new Set(selectedFlow?.partners.map((p) => p.id) ?? []));
	// Only the biggest partners get names, or busy orgs turn into a pile of text.
	const named = $derived(new Set(selectedFlow?.partners.slice(0, 12).map((p) => p.id) ?? []));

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

	// Canvas can't use CSS variables, and the tokens are light-dark() pairs, so a probe element
	// resolves them to plain colors. Read again whenever the theme changes.
	let colors = {
		edge: '',
		node: '',
		nodeDim: '',
		lit: '',
		ring: '',
		halo: '',
		label: '',
		sent: '',
		received: ''
	};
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
			sent: get('--accent-ink'),
			received: get('--green')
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

		// Unselected links in one stroke per width, so thousands stay cheap.
		const faint = selected || person ? 0.05 : 0.18;
		for (const [min, max, w] of [
			[0, 1e6, 0.5],
			[1e6, 1e8, 1],
			[1e8, Infinity, 2]
		]) {
			ctx.beginPath();
			for (const l of links) {
				if (l.amount < min || l.amount >= max) continue;
				if (selected && (l.source === selected || l.target === selected)) continue;
				ctx.moveTo(l.source.x!, l.source.y!);
				ctx.lineTo(l.target.x!, l.target.y!);
			}
			ctx.strokeStyle = colors.edge;
			ctx.globalAlpha = faint;
			ctx.lineWidth = w / k;
			ctx.stroke();
		}
		ctx.globalAlpha = 1;
		if (selected) {
			for (const l of links) {
				if (l.source !== selected && l.target !== selected) continue;
				ctx.beginPath();
				ctx.moveTo(l.source.x!, l.source.y!);
				ctx.lineTo(l.target.x!, l.target.y!);
				ctx.strokeStyle = l.source === selected ? colors.sent : colors.received;
				ctx.globalAlpha = 0.55;
				ctx.lineWidth = Math.max(1, Math.log10(l.amount / 100) / 2) / k;
				ctx.stroke();
			}
			ctx.globalAlpha = 1;
		}
		if (person) {
			for (const l of personLinks) {
				ctx.beginPath();
				ctx.moveTo(l.source.x!, l.source.y!);
				ctx.lineTo(l.target.x!, l.target.y!);
				ctx.strokeStyle = colors.sent;
				ctx.globalAlpha = 0.7;
				ctx.lineWidth = Math.max(1, Math.log10(l.amount / 100) / 2) / k;
				ctx.stroke();
			}
			ctx.globalAlpha = 1;
		}

		const dimmed = selected || person;
		for (const n of nodes) {
			const lit = n === selected || neighbors.has(n.id) || personNodes.has(n);
			ctx.beginPath();
			ctx.arc(n.x!, n.y!, n.r, 0, Math.PI * 2);
			ctx.fillStyle = lit ? colors.lit : dimmed ? colors.nodeDim : colors.node;
			ctx.fill();
			if (n === selected || n === hovered) {
				ctx.lineWidth = 2 / k;
				ctx.strokeStyle = colors.ring;
				ctx.stroke();
			}
		}

		// Names: big dots once they're big on screen, plus the selection and its partners.
		ctx.font = `${12 / k}px system-ui, sans-serif`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		ctx.lineJoin = 'round';
		for (const n of nodes) {
			const lit = n === selected || n === hovered || neighbors.has(n.id) || personNodes.has(n);
			const show = selected
				? n === selected || n === hovered || named.has(n.id)
				: person
					? n === hovered || personNamed.has(n)
					: n === hovered || n.r * k >= 9;
			if (!show) continue;
			const y = n.y! + n.r + 3 / k;
			ctx.lineWidth = 3 / k;
			ctx.strokeStyle = colors.halo;
			ctx.globalAlpha = 0.9;
			ctx.strokeText(n.name, n.x!, y);
			ctx.globalAlpha = 1;
			ctx.fillStyle = lit ? colors.sent : colors.label;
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

	/** Fits the picked person's orgs, or everything. */
	function view() {
		fit(person && personNodes.size ? [...personNodes] : nodes);
	}

	function fit(these: Node[] = nodes) {
		let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
		for (const n of these) {
			x0 = Math.min(x0, n.x! - n.r);
			y0 = Math.min(y0, n.y! - n.r);
			x1 = Math.max(x1, n.x! + n.r);
			y1 = Math.max(y1, n.y! + n.r);
		}
		// Capped, so one or two orgs don't fill the screen.
		const k = Math.min(3, 0.92 * Math.min(width / (x1 - x0), height / (y1 - y0)));
		const t = zoomIdentity
			.translate(width / 2, height / 2)
			.scale(k)
			.translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
		select(canvas).call(zoomer.transform, t);
	}

	function focus(n: Node) {
		const k = Math.max(transform.k, 1.2);
		select(canvas).call(zoomer.transform, zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-n.x!, -n.y!));
	}

	function choose(n: Node | null, center = false) {
		if (person || personLoading) {
			personAsk?.abort();
			person = null;
			personLoading = false;
		}
		selected = n;
		const url = new URL(page.url.href);
		url.searchParams.delete('u');
		if (n) url.searchParams.set('org', n.slug);
		else url.searchParams.delete('org');
		replaceState(url, {});
		if (n && center) focus(n);
		draw();
	}

	function nodeAt(e: MouseEvent) {
		const rect = canvas.getBoundingClientRect();
		const [x, y] = transform.invert([e.clientX - rect.left, e.clientY - rect.top]);
		const n = sim.find(x, y, 30);
		if (!n) return null;
		const d = Math.hypot(n.x! - x, n.y! - y);
		return d <= n.r + 4 / transform.k ? n : null;
	}

	$effect(() => {
		isDark();
		readColors();
		draw();
	});

	/** The chart and its side panel over the whole screen. */
	let big = $state(page.url.searchParams.has('big'));
	$effect(() => {
		const state = { big };
		untrack(() => keepInUrl(state));
	});
	function toggleBig() {
		big = !big;
		// Once the canvas has its new size.
		setTimeout(() => {
			if (!touched) view();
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

		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		sim = forceSimulation(nodes)
			.force(
				'link',
				forceLink<Node, Link>(links).distance((l) => 18 + l.source.r + l.target.r)
			)
			.force('charge', forceManyBody<Node>().strength(-28).distanceMax(600))
			.force('x', forceX<Node>().strength(0.04))
			.force('y', forceY<Node>().strength(0.04))
			.force('collide', forceCollide<Node>((n) => n.r + 1.5))
			.on('tick', () => {
				// With less motion asked for, the dots aren't drawn until they've stopped moving.
				if (still) return;
				if (!touched && sim.alpha() > 0.05) view();
				draw();
			})
			.on('end', () => {
				settling = false;
				if (!touched) view();
			});

		const start = bySlug.get(page.url.searchParams.get('org') ?? '');
		if (start) selected = start;
		const who = page.url.searchParams.get('u');
		if (who && !start) loadPerson(who);

		return () => {
			sim.stop();
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	});
</script>

<Meta
	title={shareWho ? `${shareWho.full_name ?? 'Someone'}'s transfers` : shareOrg ? `${shareOrg.name}'s transfers` : 'Transfers between orgs'}
	description={shareWho || shareOrg
		? `Money ${shareWho ? (shareWho.full_name ?? 'they') : shareOrg?.name} moved between organizations on HCB.`
		: 'Money that moved between organizations on HCB.'}
	image={shareWho ? `/og/user/${shareWho.id}` : shareOrg ? `/og/org/${shareOrg.slug}` : '/og/page/transfers'}
	keep={['u', 'org']}
/>

<PageHeader
	title="Transfers between orgs"
	figures={[
		{ label: 'Moved between orgs', value: money(nodes.reduce((n, x) => n + x.total, 0) / 2) },
		{ label: 'Orgs', value: count(nodes.length) },
		{ label: 'Transfers', value: count(transfers) }
	]}
>
	<p class="lede">Orgs that sent or got money from another org. Bigger dots are orgs that moved more money.</p>
</PageHeader>

{#snippet face(src: string | null | undefined, name: string)}
	<!-- Holds its size while the logo loads, so the row doesn't move when it arrives. -->
	<span class="face">{#if src !== undefined}<Avatar {src} {name} kind="org" />{/if}</span>
{/snippet}

<svelte:window onkeydown={(e) => e.key === 'Escape' && big && toggleBig()} />

<ChartTabs />
<div class="layout" class:big>
	<aside>
		<ChartFind orgs={ranked} logos={faces.orgs} onneed={(slugs) => faces.need([], slugs)} onorg={(i) => choose(nodes[i], true)} onperson={loadPerson} />

		{#if person}
			<h2 class="who">
				<a href="/user/{person.user.id}"
					><Avatar src={person.user.photo} name={person.user.full_name ?? ''} kind="user" size={26} label={person.user.full_name ?? 'No name'} /></a
				>
			</h2>
			{#if personLinks.length}
				<p class="muted">Moved {money(personMoved)} over {count(personTransfers)} {personTransfers === 1 ? 'transfer' : 'transfers'} between orgs.</p>
				<ol class="partners">
					{#each personLinks.slice(0, 25) as l (l.source.id + l.target.id)}
						<li>
							<span class="pair">
								<button type="button" onclick={() => focus(l.source)}>{@render face(faces.orgs[l.source.slug], l.source.name)}{l.source.name}</button>
								<span class="to">to <button type="button" onclick={() => focus(l.target)}>{@render face(faces.orgs[l.target.slug], l.target.name)}{l.target.name}</button></span>
							</span>
							<span class="amounts">{money(l.amount)}</span>
						</li>
					{/each}
				</ol>
				{#if personLinks.length > 25}<p class="muted">and {count(personLinks.length - 25)} more</p>{/if}
			{:else}
				<p class="muted">No transfers between orgs.</p>
			{/if}
			{#if personTeams.length}
				<h2>On {count(personTeams.length)} {personTeams.length === 1 ? 'team' : 'teams'}</h2>
				<ol class="partners">
					{#each personTeams.slice(0, 12) as o (o.id)}
						{@const n = byId.get(o.id)}
						<li>
							{#if n}
								<button type="button" onclick={() => focus(n)}>{@render face(o.logo, o.name)}{o.name}</button>
							{:else}
								<a href="/org/{o.slug}">{@render face(o.logo, o.name)}{o.name}</a>
							{/if}
						</li>
					{/each}
				</ol>
				{#if personTeams.length > 12}<p class="muted">and {count(personTeams.length - 12)} more</p>{/if}
			{/if}
			<p><a href="/charts/people?u={person.user.id}">Where all their money went</a></p>
			<button type="button" class="clear" onclick={() => loadPerson(null)}>Clear</button>
		{:else if personLoading}
			<p class="muted">Loading…</p>
		{:else if selected && selectedFlow}
			<h2><a href="/org/{selected.slug}">{selected.name}</a></h2>
			<p class="totals">
				<span class="sent">Sent {money(selectedFlow.sent)}</span>
				<span class="received">Got {money(selectedFlow.received)}</span>
			</p>
			<p class="muted">{count(selectedFlow.partners.length)} orgs</p>
			<ol class="partners">
				{#each selectedFlow.partners.slice(0, 25) as p (p.id)}
					{@const n = byId.get(p.id)}
					{#if n}
						<li>
							<button type="button" onclick={() => choose(n, true)}>{n.name}</button>
							<span class="amounts">
								{#if p.sent}<span class="sent">sent {money(p.sent)}</span>{/if}
								{#if p.received}<span class="received">got {money(p.received)}</span>{/if}
							</span>
						</li>
					{/if}
				{/each}
			</ol>
			{#if selectedFlow.partners.length > 25}
				<p class="muted">and {count(selectedFlow.partners.length - 25)} more</p>
			{/if}
			<button type="button" class="clear" onclick={() => choose(null)}>Clear</button>
		{:else}
			<h2>Moved the most</h2>
			<ol class="partners">
				{#each biggest as n (n.id)}
					<li>
						<button type="button" onclick={() => choose(n, true)}>{n.name}</button>
						<span class="amounts">{money(n.total)}</span>
					</li>
				{/each}
			</ol>
		{/if}
		<p class="key">
			{#if person}
				<span class="sent">Purple lines</span> are transfers they made.
			{:else}
				<span class="sent">Purple lines</span> are money that the selected org sent, and <span class="received">green lines</span> are money that it got.
			{/if}
		</p>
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
		{#if hovered}
			<p class="hover">{hovered.name} · {money(hovered.total)}</p>
		{/if}
		{#if settling}<p class="settling">Laying out…</p>{/if}
		<div class="tools">
			<button type="button" class="tool" onclick={toggleBig}
				>{#if big}<Minimize2 size={14} aria-hidden="true" />Close{:else}<Maximize2 size={14} aria-hidden="true" />Expand{/if}</button
			>
		</div>
		<button type="button" class="tool fit" onclick={view}>Fit</button>
	</div>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: 300px 1fr;
		gap: 1rem;
		height: 640px;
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
	.who {
		margin-top: 1rem;
	}
	.who a {
		color: inherit;
		text-decoration: none;
	}
	.pair {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.pair button {
		display: block;
		min-width: 0;
	}
	.to {
		display: flex;
		gap: 0.3em;
		color: var(--muted);
		font-size: 0.8rem;
		min-width: 0;
		white-space: nowrap;
	}
	.partners a {
		color: var(--accent-ink);
		text-decoration: none;
	}
	.face {
		display: inline-flex;
		flex: none;
		width: 18px;
		height: 18px;
		margin-right: 0.35em;
		vertical-align: -4px;
		align-items: center;
		justify-content: center;
	}
	.face :global(.avatar) {
		margin-right: 0;
	}
	h2 {
		font-size: 1rem;
		margin: 1.1rem 0 0.4rem;
	}
	.muted,
	.key {
		color: var(--muted);
		font-size: 0.85rem;
		margin: 0.3rem 0;
	}
	.key {
		margin-top: 1.25rem;
	}
	.totals {
		display: flex;
		gap: 1rem;
		margin: 0.2rem 0;
		font-variant-numeric: tabular-nums;
	}
	.sent {
		color: var(--accent-ink);
	}
	.received {
		color: var(--green);
	}
	.partners {
		list-style: none;
		padding: 0;
		margin: 0.4rem 0;
		font-size: 0.88rem;
	}
	.partners li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--border);
	}
	.partners button {
		all: unset;
		cursor: pointer;
		color: var(--accent-ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.partners button:hover {
		text-decoration: underline;
	}
	/* all: unset took the focus ring away. */
	.partners button:focus-visible {
		outline: 2px solid var(--accent-ink);
		outline-offset: 2px;
	}
	.amounts {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		font-size: 0.8rem;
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

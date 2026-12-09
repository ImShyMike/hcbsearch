<script lang="ts">
	// One box for the network charts: people by name (from the server) and orgs in the network (already on the page).
	import Avatar from './Avatar.svelte';
	import type { QuickItem } from '../../routes/api/quick/+server.ts';

	let {
		orgs,
		logos,
		onneed,
		onorg,
		onperson
	}: {
		/** Biggest first: the order matches go in when they match equally well. */
		orgs: { i: number; slug: string; name: string; detail: string }[];
		/** Logos by slug, as they load; missing ones are asked for with onneed. */
		logos: Record<string, string | null>;
		onneed: (slugs: string[]) => void;
		onorg: (i: number) => void;
		onperson: (id: string) => void;
	} = $props();

	interface Hit {
		key: string;
		label: string;
		detail: string;
		photo?: string | null;
		kind: 'org' | 'user';
		pick: () => void;
	}

	let q = $state('');
	let people = $state.raw<QuickItem[]>([]);
	let open = $state(false);
	let active = $state(-1);
	let input = $state<HTMLInputElement>();

	const orgHits = $derived.by(() => {
		const s = q.trim().toLowerCase();
		if (s.length < 2) return [];
		const starts = (n: string) => (n.toLowerCase().startsWith(s) ? 1 : 0);
		return orgs
			.filter((o) => o.name.toLowerCase().includes(s))
			.map((o, rank) => ({ o, rank }))
			.sort((a, b) => starts(b.o.name) - starts(a.o.name) || a.rank - b.rank)
			.map(({ o }) => o)
			.slice(0, 5);
	});
	const groups = $derived(
		[
			{
				title: 'People',
				hits: people.map(
					(p): Hit => ({ key: p.href, kind: 'user', label: p.label, detail: p.detail, photo: p.avatar?.src ?? null, pick: () => onperson(p.href.replace('/user/', '')) })
				)
			},
			{
				title: 'Orgs in the network',
				hits: orgHits.map(
					(o): Hit => ({ key: `o${o.i}`, kind: 'org', label: o.name, detail: o.detail, photo: logos[o.slug], pick: () => onorg(o.i) })
				)
			}
		].filter((g) => g.hits.length)
	);
	const hits = $derived(groups.flatMap((g) => g.hits));
	$effect(() => {
		const missing = orgHits.map((o) => o.slug).filter((s) => logos[s] === undefined);
		if (missing.length) onneed(missing);
	});
	const offset = (gi: number) => groups.slice(0, gi).reduce((n, g) => n + g.hits.length, 0);

	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;
	function update() {
		clearTimeout(timer);
		controller?.abort();
		active = -1;
		open = true;
		const text = q.trim();
		if (text.length < 2) return (people = []);
		timer = setTimeout(async () => {
			controller = new AbortController();
			try {
				const res = await fetch(`/api/quick?only=users&q=${encodeURIComponent(text)}`, { signal: controller.signal });
				people = ((await res.json()).groups[0]?.items ?? []) as QuickItem[];
			} catch (e) {
				if ((e as Error).name !== 'AbortError') people = [];
			}
		}, 150);
	}

	function pick(h: Hit | undefined) {
		if (!h) return;
		h.pick();
		q = '';
		people = [];
		open = false;
		input?.blur();
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			if (!hits.length) return;
			e.preventDefault();
			open = true;
			const n = hits.length + 1;
			active = ((active + 1 + (e.key === 'ArrowDown' ? 1 : n - 1)) % n) - 1;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			pick(hits[Math.max(active, 0)]);
		} else if (e.key === 'Escape') {
			open = false;
		}
	}
</script>

<div class="find">
	<input
		bind:this={input}
		bind:value={q}
		type="search"
		placeholder="Find a person or an org"
		aria-label="Find a person or an org"
		autocomplete="off"
		spellcheck="false"
		role="combobox"
		aria-expanded={open && hits.length > 0}
		aria-controls="people-find"
		aria-autocomplete="list"
		aria-activedescendant={open && active >= 0 ? `pf-${active}` : undefined}
		oninput={update}
		onfocus={() => (open = true)}
		onblur={() => (open = false)}
		{onkeydown}
	/>
	{#if open && hits.length}
		<div class="list" id="people-find" role="listbox" aria-label="Matches">
			{#each groups as g, gi (g.title)}
				<div role="group" aria-label={g.title}>
					<div class="title" aria-hidden="true">{g.title}</div>
					{#each g.hits as h, hi (h.key)}
						{@const n = offset(gi) + hi}
						<div
							id="pf-{n}"
							class="hit"
							class:active={n === active}
							role="option"
							aria-selected={n === active}
							tabindex="-1"
							onmousedown={(e) => e.preventDefault()}
							onclick={() => pick(h)}
							onkeydown={() => {}}
						>
							<span class="face">{#if h.photo !== undefined}<Avatar src={h.photo} name={h.label} kind={h.kind} size={20} />{/if}</span>
							<span class="label">{h.label}</span>
							<span class="detail">{h.detail}</span>
						</div>
					{/each}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.find {
		position: relative;
		margin-top: 0.6rem;
	}
	input {
		width: 100%;
		box-sizing: border-box;
		padding: 0.45rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		font: inherit;
		background: var(--surface);
		color: var(--text);
	}
	.list {
		position: absolute;
		z-index: 5;
		left: 0;
		right: 0;
		top: calc(100% + 4px);
		max-height: 340px;
		overflow-y: auto;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: 8px;
		padding: 0.25rem 0;
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.12);
	}
	.title {
		font-size: 0.75rem;
		color: var(--muted);
		padding: 0.35rem 0.7rem 0.15rem;
	}
	.hit {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0.7rem;
		cursor: pointer;
		font-size: 0.88rem;
	}
	.hit.active,
	.hit:hover {
		background: var(--accent);
		color: var(--on-accent);
	}
	.face {
		display: inline-flex;
		flex: none;
		width: 20px;
		height: 20px;
		align-items: center;
		justify-content: center;
	}
	/* The slot already spaces it from the name. */
	.face :global(.avatar) {
		margin-right: 0;
	}
	.label {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.detail {
		font-size: 0.78rem;
		color: var(--muted);
		white-space: nowrap;
	}
	.hit.active .detail,
	.hit:hover .detail {
		color: inherit;
	}
</style>

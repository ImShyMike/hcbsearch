<script lang="ts">
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import type { Component } from 'svelte';
	import type { QuickGroup } from '../../routes/api/quick/+server.ts';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import User from '@lucide/svelte/icons/user';
	import Avatar from './Avatar.svelte';
	import { FILTER_ICONS, MODE_ICONS, typeIcon } from '#lib/icons.ts';
	import { filterToken, statusKey, type FilterKey } from '#lib/search/query.ts';
	import { count } from '#lib/format.ts';
	import { FILTERS, type FilterSpec } from '#lib/search/syntax.ts';
	import { isSearchMode, type SearchMode } from '#lib/search/modes.ts';

	let {
		value = '',
		placeholder = '',
		mode = 'transactions',
		scoped = false,
		scope = '/',
		typeToSearch = false
	}: {
		value?: string;
		placeholder?: string;
		mode?: SearchMode;
		/** The page whose transactions the box searches, like /org/hq: values come from those. */
		scope?: string;
		/** A search inside one page (an org, a card...): no in:, and no names to jump to. */
		scoped?: boolean;
		/** The page's main search: typing anywhere on the page types here. */
		typeToSearch?: boolean;
	} = $props();

	type Icon = Component<Record<string, unknown>>;
	/** Either a page to open, or text that goes in the box. */
	interface Suggestion {
		label: string;
		detail: string;
		icon?: Icon;
		/** An org's logo or a person's photo, shown in place of the icon. */
		avatar?: { src: string | null; kind: 'org' | 'user' };
		href?: string;
		fill?: string;
		/** Where the cursor goes after filling. */
		caret?: number;
		/** A filter or one of its values: a short label, then a longer hint. */
		syntax?: boolean;
	}

	const GROUP_ICONS: Record<string, Icon> = {
		'Go to': CornerDownRight,
		Organizations: MODE_ICONS.orgs,
		Users: User,
		Cards: MODE_ICONS.cards,
		'Card grants': MODE_ICONS.grants
	};
	const PER_GROUP = 4;
	const PER_VALUES = 8;

	// Filters whose values come from the transactions the rest of the search finds.
	const LIVE: FilterKey[] = ['type', 'status', 'category', 'org', 'user', 'tag', 'merchant', 'to', 'from'];
	// Few enough values to fetch them all once, then narrow down while typing.
	const FEW: FilterKey[] = ['type', 'status', 'category'];
	/** Statuses and types match as words: "manual sub" finds manual_submission_required. */
	const WORDS: FilterKey[] = ['type', 'status'];
	const VALUE_ICONS: Partial<Record<FilterKey, Icon>> = { org: MODE_ICONS.orgs, user: User };
	interface Value {
		value: string;
		label: string;
		count: number;
		token: string;
	}
	const valueCache = new Map<string, Promise<Value[]>>();

	const specs = $derived(FILTERS[mode].filter((f) => !(scoped && f.key === 'in')));
	// Names that finish an org: or user: filter come from the quick search.
	const NAMED: Record<string, string> = { org: 'Organizations', user: 'Users' };

	// svelte-ignore state_referenced_locally
	let q = $state(value);
	// A new search from a link (a facet, a page) puts its text in the box.
	$effect(() => {
		q = value;
	});
	let groups = $state<{ title: string; items: Suggestion[] }[]>([]);
	let active = $state(-1);
	let open = $state(false);
	let input = $state<HTMLInputElement>();
	const items = $derived(groups.flatMap((g) => g.items));
	// Arrow keys keep the picked row in view.
	$effect(() => {
		if (active >= 0) document.getElementById(`sg-${active}`)?.scrollIntoView({ block: 'nearest' });
	});

	// The picked row's cut-off text, shown in a tooltip under it. It floats, so nothing moves.
	let wrap = $state<HTMLDivElement>();
	let tip = $state<{ lines: string[]; top: number; left: number; max: number } | null>(null);
	function placeTip() {
		const row = open && active >= 0 ? document.getElementById(`sg-${active}`) : null;
		const cut = row ? [...row.querySelectorAll<HTMLElement>('.label, .detail')].filter((e) => e.scrollWidth > e.clientWidth) : [];
		if (!row || !wrap || !cut.length) return (tip = null);
		const box = wrap.getBoundingClientRect();
		const r = row.getBoundingClientRect();
		// Starts under the first cut-off text, and stays inside the box's width.
		const left = Math.max(0, Math.min(cut[0].getBoundingClientRect().left - box.left, box.width - 320));
		tip = { lines: cut.map((e) => e.textContent ?? ''), top: r.bottom - box.top + 4, left, max: box.width - left };
	}
	$effect(() => {
		void active;
		void open;
		void groups;
		queueMicrotask(placeTip);
	});
	const start = (gi: number) => groups.slice(0, gi).reduce((n, g) => n + g.items.length, 0);

	/** The filter being typed at the end of the box, like "type:don" or "-org:mac". */
	function filterAtEnd(text: string) {
		const m = /(^|\s)(-?)([a-z][a-z-]*):("?[^\s"]*)$/i.exec(text);
		const spec = m && specs.find((f) => f.key === m[3].toLowerCase());
		return m && spec ? { neg: m[2], spec, partial: m[4].replace(/^"/, ''), at: m.index + m[1].length } : null;
	}

	/** A word at the end of the box that could be the start of a filter's name, like "ty" or "-gr". */
	function keyAtEnd(text: string) {
		const m = /(^|\s)(-?)([a-z][a-z-]*)$/i.exec(text);
		return m ? { neg: m[2], partial: m[3].toLowerCase(), at: m.index + m[1].length } : null;
	}

	const quote = (v: string) => (/[\s"]/.test(v) ? `"${v.replace(/"/g, '')}"` : v);
	// Suggestions are for the word at the cursor: `head` is the text before it, `rest` what follows
	// that word, so a filter can be finished in the middle of the box.
	let head = '';
	let rest = '';
	function readCaret() {
		const caret = input && document.activeElement === input ? (input.selectionStart ?? q.length) : q.length;
		const tail = q.slice(caret);
		head = q.slice(0, caret);
		rest = tail.slice(/^\S*/.exec(tail)![0].length);
	}

	/** Puts a finished token in place of the word at the cursor, then a space. */
	const putToken = (at: number, token: string) => ({
		fill: `${q.slice(0, at)}${token}${rest || ' '}`,
		caret: at + token.length + 1
	});
	/** Puts a filter's name in, ready for its value. */
	const startFilter = (at: number, token: string) => ({ fill: `${q.slice(0, at)}${token}${rest}`, caret: at + token.length });

	const keyItem = (f: FilterSpec, neg: string, at: number): Suggestion => ({
		label: `${neg}${f.key}:`,
		detail: f.hint,
		icon: FILTER_ICONS[f.key],
		...startFilter(at, `${neg}${f.key}:`),
		syntax: true
	});

	/** Every filter, for an empty box or one that just finished a word. */
	const allFilters = () => [{ title: 'Filters', items: specs.map((f) => keyItem(f, '', head.length)) }];

	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;

	/** Names that match: orgs and people, or only the kind a ?mode= page searches. */
	async function quick(text: string, only?: SearchMode): Promise<QuickGroup[]> {
		controller?.abort();
		controller = new AbortController();
		// Words in records and activity match people and organizations, so those get names too.
		const kind = only && only !== 'transactions' && only !== 'records' && only !== 'activity' ? `only=${only}` : 'scope=names';
		const res = await fetch(`/api/quick?${kind}&q=${encodeURIComponent(text)}`, { signal: controller.signal });
		return (await res.json()).groups;
	}

	function values(key: FilterKey, typed: string, context: string): Promise<Value[]> {
		const params = new URLSearchParams({ key, v: typed, q: context, in: scope });
		const id = params.toString();
		let hit = valueCache.get(id);
		if (!hit) {
			hit = fetch(`/api/values?${id}`).then((r) => (r.ok ? r.json().then((b) => b.values as Value[]) : []));
			hit.catch(() => valueCache.delete(id));
			if (valueCache.size > 200) valueCache.clear();
			valueCache.set(id, hit);
		}
		return hit;
	}

	/** Values containing what's typed, ones that start with it first. */
	function narrow(key: FilterKey, list: Value[], typed: string) {
		const norm = (s: string) => (WORDS.includes(key) ? statusKey(s) : s.trim().toLowerCase());
		const p = norm(typed);
		if (!p) return list;
		const hits = list.filter((v) => norm(v.value).includes(p) || norm(v.label).includes(p));
		const starts = (v: Value) => norm(v.label).startsWith(p) || norm(v.value).startsWith(p);
		return [...hits.filter(starts), ...hits.filter((v) => !starts(v))];
	}

	function valueItems(key: FilterKey, neg: string, at: number, list: Value[]): Suggestion[] {
		return list.slice(0, PER_VALUES).map((v) => {
			const token = `${neg}${filterToken(key, v.token)}`;
			const words = WORDS.includes(key);
			return {
				label: words ? token : v.label,
				detail: `${count(v.count)} ${v.count === 1 ? 'transaction' : 'transactions'}`,
				icon: key === 'type' ? typeIcon(v.value) : (VALUE_ICONS[key] ?? FILTER_ICONS[key]),
				...putToken(at, token),
				syntax: words
			};
		});
	}

	/** Names from the quick search, for org: and user: values the search doesn't reach. */
	async function namedItems(key: 'org' | 'user', f: { neg: string; partial: string; at: number }): Promise<Suggestion[]> {
		const found = await quick(f.partial);
		const g = found.find((g) => g.title === NAMED[key]);
		// Private orgs only have pages here, not HCB slugs an org: filter could use.
		const usable = (g?.items ?? []).filter((i) => key !== 'org' || i.href.startsWith('/org/'));
		return usable.slice(0, PER_GROUP).map((i) => ({
			label: i.label,
			detail: i.detail,
			icon: GROUP_ICONS[NAMED[key]],
			...putToken(f.at, `${f.neg}${filterToken(key, key === 'org' ? i.href.replace('/org/', '') : i.label)}`)
		}));
	}

	/** Orgs with sub-organizations, for parent:, by slug so the filter finds that exact org. */
	async function parentItems(f: { neg: string; partial: string; at: number }): Promise<Suggestion[]> {
		controller?.abort();
		controller = new AbortController();
		const res = await fetch(`/api/parents?v=${encodeURIComponent(f.partial)}`, { signal: controller.signal });
		const found: { slug: string; name: string; logo: string | null; children: number }[] = (await res.json()).parents;
		return found.map((o) => ({
			label: o.name,
			detail: `${count(o.children)} ${o.children === 1 ? 'sub-org' : 'sub-orgs'}`,
			avatar: { src: o.logo, kind: 'org' as const },
			...putToken(f.at, `${f.neg}parent:${o.slug}`)
		}));
	}

	/**
	 * People who made orgs, for creator:. The whole name goes in quotes so creator:"Alex Ren" isn't everyone
	 * with Alex in their name, and the usr_ ID when someone else who made orgs has the same name.
	 */
	async function creatorItems(f: { neg: string; partial: string; at: number }): Promise<Suggestion[]> {
		controller?.abort();
		controller = new AbortController();
		const res = await fetch(`/api/creators?v=${encodeURIComponent(f.partial)}`, { signal: controller.signal });
		const found: { id: string; full_name: string; photo: string | null; orgs: number; namesakes: number }[] = (await res.json()).creators;
		return found.map((c) => {
			const token = `${f.neg}creator:${c.namesakes ? c.id : `"${c.full_name.replace(/"/g, '')}"`}`;
			return {
				label: c.full_name,
				detail: `Made ${count(c.orgs)} ${c.orgs === 1 ? 'organization' : 'organizations'}`,
				avatar: { src: c.photo, kind: 'user' as const },
				...putToken(f.at, token)
			};
		});
	}

	function show(next: { title: string; items: Suggestion[] }[]) {
		groups = next.filter((g) => g.items.length);
		active = -1;
		open = groups.length > 0 && document.activeElement === input;
	}

	function update() {
		clearTimeout(timer);
		controller?.abort();
		readCaret();
		if (!head.trim() || /\s$/.test(head)) return show(allFilters());

		const f = filterAtEnd(head);
		if (f && mode === 'transactions' && LIVE.includes(f.spec.key as FilterKey)) {
			const key = f.spec.key as FilterKey;
			const context = `${q.slice(0, f.at)}${rest}`.trim();
			const title = `${key}:`;
			const few = FEW.includes(key);
			const asked = q;
			// What's already known shows right away; the server's answer for the typed text follows.
			const local = valueCache.get(new URLSearchParams({ key, v: few ? '' : f.partial, q: context, in: scope }).toString());
			if (!local) {
				const all = valueCache.get(new URLSearchParams({ key, v: '', q: context, in: scope }).toString());
				all?.then((list) => q === asked && show([{ title, items: valueItems(key, f.neg, f.at, narrow(key, list, f.partial)) }]));
			}
			timer = setTimeout(
				async () => {
					try {
						const list = narrow(key, await values(key, few ? '' : f.partial, context), f.partial);
						if (q !== asked) return;
						let items = valueItems(key, f.neg, f.at, list);
						if (!items.length && (key === 'org' || key === 'user') && f.partial.length >= 2) items = await namedItems(key, f);
						if (q === asked) show([{ title, items }]);
					} catch (e) {
						if ((e as Error).name !== 'AbortError') show([]);
					}
				},
				local ? 0 : 120
			);
			return;
		}
		if (f) {
			const p = f.partial.toLowerCase();
			const { key } = f.spec;
			const fixed = f.spec.values ?? (f.spec.examples ?? []).map((value) => ({ value, hint: 'example' }));
			if (fixed.length) {
				const isType = key === 'type' && mode === 'transactions';
				return show([
					{
						title: `${key}:`,
						items: fixed
							.filter((v) => v.value.toLowerCase().startsWith(p) && v.value.toLowerCase() !== p)
							.map((v) => ({
								label: `${f.neg}${key}:${quote(v.value)}`,
								detail: v.hint ?? '',
								icon: isType ? typeIcon(v.value) : key === 'in' && isSearchMode(v.value) ? MODE_ICONS[v.value] : undefined,
								...putToken(f.at, `${f.neg}${key}:${quote(v.value)}`),
								syntax: true
							}))
					}
				]);
			}
			if ((!NAMED[key] && key !== 'creator' && key !== 'parent') || p.length < 2) return show([]);
			timer = setTimeout(async () => {
				try {
					const items =
						key === 'creator' ? await creatorItems(f) : key === 'parent' ? await parentItems(f) : await namedItems(key as 'org' | 'user', f);
					show([{ title: `${key}:`, items }]);
				} catch (e) {
					if ((e as Error).name !== 'AbortError') show([]);
				}
			}, 150);
			return;
		}

		// A word that starts a filter's name, plus (on the main search) pages for plain words.
		const k = keyAtEnd(head);
		const keys = k ? [{ title: 'Filters', items: specs.filter((s) => s.key.startsWith(k.partial)).map((s) => keyItem(s, k.neg, k.at)) }] : [];
		const text = /[:"]/.test(q) ? '' : q.trim();
		if (scoped || text.length < 2) return show(keys);
		show(keys);
		timer = setTimeout(async () => {
			try {
				const found = await quick(text, mode);
				show([
					...found
						.filter((g) => g.title in GROUP_ICONS)
						.map((g) => ({
							title: g.title,
							items: g.items.slice(0, PER_GROUP).map((i) => ({ label: i.label, detail: i.detail, icon: GROUP_ICONS[g.title], avatar: i.avatar, href: i.href }))
						})),
					...keys
				]);
			} catch (e) {
				if ((e as Error).name !== 'AbortError') show(keys);
			}
		}, 150);
	}

	function choose(s: Suggestion | undefined) {
		if (!s) return;
		if (s.href) {
			open = false;
			// Bare HCB ids redirect on the server, which goto can't follow.
			goto(s.href).catch(() => location.assign(s.href!));
		} else if (s.fill !== undefined) {
			q = s.fill;
			input?.focus();
			const caret = s.caret ?? q.length;
			tick().then(() => {
				input?.setSelectionRange(caret, caret);
				update();
			});
		}
	}

	function onkeydown(e: KeyboardEvent) {
		if (!open || !items.length) return;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const n = items.length + 1; // -1, nothing picked, is a stop too
			active = ((active + 1 + (e.key === 'ArrowDown' ? 1 : n - 1)) % n) - 1;
		} else if (e.key === 'Enter' && active >= 0) {
			e.preventDefault();
			choose(items[active]);
		} else if (e.key === 'Tab' && items[Math.max(active, 0)]?.fill !== undefined && !e.shiftKey) {
			e.preventDefault();
			choose(items[Math.max(active, 0)]);
		} else if (e.key === 'Escape') {
			open = false;
		}
	}
</script>

<div class="suggest" bind:this={wrap}>
	<input
		bind:this={input}
		bind:value={q}
		type="search"
		name="q"
		{placeholder}
		aria-label="Search"
		autocomplete="off"
		spellcheck="false"
		data-type-to-search={typeToSearch || undefined}
		role="combobox"
		aria-expanded={open}
		aria-controls="suggestions"
		aria-autocomplete="list"
		aria-activedescendant={open && active >= 0 ? `sg-${active}` : undefined}
		oninput={update}
		onfocus={update}
		onclick={update}
		onkeyup={(e) => ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && update()}
		onblur={() => (open = false)}
		{onkeydown}
	/>
	{#if open}
		<div class="list" id="suggestions" role="listbox" aria-label="Suggestions" onscroll={placeTip}>
			{#each groups as g, gi (g.title)}
				<div class="group" role="group" aria-label={g.title}>
					<div class="title" aria-hidden="true">{g.title}</div>
					{#each g.items as s, si (s.label + si)}
						{@const i = start(gi) + si}
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<div
							id="sg-{i}"
							class="item"
							class:active={i === active}
							class:syntax={s.syntax}
							role="option"
							tabindex="-1"
							aria-selected={i === active}
							onmousedown={(e) => e.preventDefault()}
							onclick={() => choose(s)}
							onmousemove={() => (active = i)}
						>
							<span class="label">{#if s.avatar}<Avatar src={s.avatar.src} name={s.label} kind={s.avatar.kind} size={16} />{:else if s.icon}<s.icon />{/if}{s.label}</span>
							{#if s.detail}<span class="detail">{s.detail}</span>{/if}
						</div>
					{/each}
				</div>
			{/each}
		</div>
		{#if tip}
			<div class="tip" aria-hidden="true" style:top="{tip.top}px" style:left="{tip.left}px" style:max-width="{tip.max}px">
				{#each tip.lines as line, li (li)}<div>{line}</div>{/each}
			</div>
		{/if}
	{/if}
</div>

<style>
	.suggest {
		position: relative;
		display: flex;
		flex: 1;
		min-width: 0;
	}
	.list {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		z-index: 5;
		max-height: min(60vh, 26rem);
		overflow-y: auto;
		/* Rows sit a little in from the sides, so the picked one doesn't run into the scrollbar. */
		padding: 0.25rem 0.3rem 0.4rem;
		scrollbar-width: thin;
		scrollbar-color: var(--border-strong) transparent;
		text-align: left;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
	}
	.title {
		margin: 0.5rem 0.6rem 0.15rem;
		font-size: var(--fs-xs);
		font-weight: 600;
		color: var(--muted);
	}
	.item {
		display: flex;
		gap: 0.75rem;
		align-items: baseline;
		padding: 0.4rem 0.6rem;
		border-radius: 4px;
		cursor: pointer;
	}
	.item.active {
		background: var(--accent);
		color: var(--on-accent);
	}
	.label {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.detail {
		flex-shrink: 0;
		max-width: 45%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--fs-sm);
		font-variant-numeric: tabular-nums;
		color: var(--muted);
	}
	.item.active .detail,
	.item.active :global(.icon) {
		color: var(--on-accent);
	}
	.syntax .label {
		flex: 0 0 auto;
		min-width: 13rem;
		font-family: ui-monospace, monospace;
		font-size: var(--fs-sm);
	}
	.syntax .detail {
		flex: 1;
		min-width: 0;
		max-width: none;
	}
	@media (max-width: 600px) {
		.syntax .label {
			min-width: 45%;
		}
	}
	.tip {
		position: absolute;
		z-index: 6;
		padding: 0.35rem 0.6rem;
		font-size: var(--fs-sm);
		line-height: 1.4;
		text-align: left;
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
		pointer-events: none;
	}
</style>

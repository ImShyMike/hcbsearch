<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import type { QuickGroup, QuickItem } from '../../routes/api/quick/+server.ts';
	import Avatar from './Avatar.svelte';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import Search from '@lucide/svelte/icons/search';
	import User from '@lucide/svelte/icons/user';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { MODE_ICONS, PAGE_ICONS } from '#lib/icons.ts';

	const PAGES: QuickItem[] = [
		{ label: 'Search transactions', detail: '', href: '/' },
		{ label: 'Browse', detail: '', href: '/?mode=transactions' },
		{ label: 'Feed', detail: '', href: '/feed' },
		{ label: 'Transfers between orgs', detail: '', href: '/transfers' },
		{ label: 'Rankings', detail: '', href: '/rankings' },
		{ label: 'Stats', detail: '', href: '/stats' },
		{ label: 'Status', detail: '', href: '/status' }
	];

	let dialog: HTMLDialogElement;
	let input = $state<HTMLInputElement>();
	let q = $state('');
	let found = $state<QuickGroup[]>([]);
	let loading = $state(false);
	let active = $state(0);
	let shortcut = $state('Ctrl K');

	// "See all" is the last option of its group, so the arrow keys reach it too.
	type Item = QuickItem & { more?: boolean };
	const groups = $derived.by(() => {
		const text = q.trim().toLowerCase();
		const pages = PAGES.filter((p) => !text || p.label.toLowerCase().includes(text));
		const out: { title: string; items: Item[] }[] = found.map((g) => ({
			title: g.title,
			items: g.all ? [...g.items, { label: `See all ${g.title.toLowerCase()}`, detail: '', href: g.all, more: true }] : g.items
		}));
		if (text) out.push({ title: 'Search', items: [{ label: `Transactions matching “${q.trim()}”`, detail: '', href: `/?q=${encodeURIComponent(q.trim())}` }] });
		if (pages.length) out.push({ title: 'Pages', items: pages });
		return out;
	});
	const items = $derived(groups.flatMap((g) => g.items));
	// Read out after each search, since the list changes without the focus moving.
	const matches = $derived(found.reduce((n, g) => n + g.items.length, 0));
	const status = $derived(loading ? 'Searching' : q.trim().length >= 2 ? `${matches || 'No'} ${matches === 1 ? 'match' : 'matches'}` : '');

	const GROUP_ICONS = {
		'Go to': CornerDownRight,
		Organizations: MODE_ICONS.orgs,
		Users: User,
		Cards: MODE_ICONS.cards,
		'Card grants': MODE_ICONS.grants,
		Transactions: MODE_ICONS.transactions,
		Search
	} as Record<string, typeof Search>;
	const iconFor = (g: { title: string }, item: QuickItem) => (g.title === 'Pages' ? PAGE_ICONS[item.href] : GROUP_ICONS[g.title]) ?? Search;

	export function open() {
		if (dialog.open) return;
		dialog.showModal();
		input?.select();
	}

	function close() {
		dialog.close();
	}

	function go(item: QuickItem | undefined) {
		if (!item) return;
		close();
		// Bare HCB ids redirect on the server, which goto can't follow.
		goto(item.href).catch(() => location.assign(item.href));
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;
	function search() {
		active = 0;
		clearTimeout(timer);
		controller?.abort();
		const text = q.trim();
		if (text.length < 2) {
			found = [];
			loading = false;
			return;
		}
		loading = true;
		timer = setTimeout(async () => {
			controller = new AbortController();
			try {
				const res = await fetch(`/api/quick?q=${encodeURIComponent(text)}`, { signal: controller.signal });
				found = (await res.json()).groups;
				active = 0;
			} catch (e) {
				if ((e as Error).name === 'AbortError') return;
				found = [];
			}
			loading = false;
		}, 150);
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (!items.length) return;
			active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
			dialog.querySelector(`#qp-${active}`)?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter') {
			e.preventDefault();
			go(items[active]);
		}
	}

	onMount(() => {
		if (/Mac|iPhone|iPad/.test(navigator.platform)) shortcut = '⌘K';
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				if (dialog.open) close();
				else open();
				return;
			}
			if (e.metaKey || e.ctrlKey || e.altKey || dialog.open || e.isComposing) return;
			const at = e.target as HTMLElement | null;
			if (at?.closest('input, textarea, select, [contenteditable]')) return;
			// On pages built around a search box, typing anywhere types into it.
			const main = document.querySelector<HTMLInputElement>('input[data-type-to-search]');
			if (main && e.key.length === 1 && e.key !== ' ' && e.key !== '/') {
				// A search already in the box gets a space, so the new word starts a new term.
				if (main.value && !main.value.endsWith(' ')) main.value += ' ';
				main.focus();
				main.setSelectionRange(main.value.length, main.value.length);
				return;
			}
			// / goes to the page's own search box, like on GitHub, or to this one on pages without one.
			if (e.key !== '/') return;
			e.preventDefault();
			const box = document.querySelector<HTMLInputElement>('main input[name="q"]');
			if (box) {
				box.focus();
				box.select();
			} else open();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});

	// Index of each item across all groups, for the highlight and arrow keys.
	const start = (gi: number) => groups.slice(0, gi).reduce((n, g) => n + g.items.length, 0);
</script>

<button type="button" class="open" onclick={open} aria-keyshortcuts={shortcut === '⌘K' ? 'Meta+K' : 'Control+K'}
	><Search /><span class="text">Search</span><kbd aria-hidden="true">{shortcut}</kbd></button
>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={dialog} aria-label="Quick search" onclick={(e) => e.target === dialog && close()}>
	<div class="panel">
		<label class="field">
			<Search size={18} />
			<input
				bind:this={input}
				bind:value={q}
				oninput={search}
				{onkeydown}
				type="text"
				placeholder="Organizations, people, cards, grants or an HCB id"
				aria-label="Quick search"
				role="combobox"
				aria-expanded="true"
				aria-controls="qp-list"
				aria-activedescendant={items.length ? `qp-${active}` : undefined}
				autocomplete="off"
				spellcheck="false"
			/>
		</label>
		<p class="visually-hidden" role="status">{status}</p>
		{#if loading && !found.length}<p class="hint"><LoaderCircle class="spin" />Searching…</p>{/if}
		{#if !loading && q.trim().length >= 2 && !found.length}<p class="hint">No matches. Enter searches transactions.</p>{/if}
		<div class="results" id="qp-list" role="listbox" aria-label="Results">
			{#each groups as g, gi (g.title)}
				<div role="group" aria-labelledby="qp-g{gi}">
					<div class="group-title" id="qp-g{gi}">{g.title}</div>
					{#each g.items as item, ii (item.href)}
						{@const i = start(gi) + ii}
						{@const I = iconFor(g, item)}
						<a
							id="qp-{i}"
							class="item"
							class:more={item.more}
							class:active={i === active}
							href={item.href}
							role="option"
							aria-selected={i === active}
							onclick={close}
							onmousemove={() => (active = i)}
						>
							<span class="label">{#if item.avatar}<Avatar src={item.avatar.src} name={item.label} kind={item.avatar.kind} size={16} />{:else if !item.more}<I />{/if}{item.label}</span>
							{#if item.detail}<span class="detail">{item.detail}</span>{/if}
						</a>
					{/each}
				</div>
			{/each}
		</div>
		<p class="keys"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>Enter</kbd> open <kbd>Esc</kbd> close</p>
	</div>
</dialog>

<style>
	.open {
		display: flex;
		align-items: center;
		width: 14rem;
		font: inherit;
		font-size: var(--fs-sm);
		color: var(--muted);
		padding: 0.3rem 0.4rem 0.3rem 0.6rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--bg);
		cursor: text;
	}
	.open:hover {
		border-color: var(--accent-ink);
	}
	.open .text {
		flex: 1;
		text-align: left;
	}
	@media (max-width: 720px) {
		.open {
			width: auto;
			padding: 0.35rem 0.45rem;
			cursor: pointer;
		}
		/* Still the button's name for screen readers. */
		.open .text {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
		.open kbd {
			display: none;
		}
		.open :global(.icon) {
			margin: 0;
		}
	}
	/* Phones keep the site links in a menu, so the header has room for the full box again. */
	@media (max-width: 600px) {
		.open {
			flex: 1 1 auto;
			min-width: 0;
			padding: 0.35rem 0.6rem;
			cursor: text;
		}
		.open .text {
			position: static;
			width: auto;
			height: auto;
			overflow: visible;
			clip-path: none;
		}
		.open :global(.icon) {
			margin-right: 0.3em;
		}
	}
	kbd {
		font: inherit;
		font-size: 0.75rem;
		padding: 0 0.3rem;
		border: 1px solid var(--border-strong);
		border-radius: 4px;
		background: var(--surface);
		color: var(--muted);
	}
	.open kbd {
		margin-left: 0.5rem;
		white-space: nowrap;
	}
	dialog {
		width: min(640px, calc(100vw - 2rem));
		max-height: calc(100vh - 8rem);
		margin: 5rem auto auto;
		padding: 0;
		border: 1px solid var(--border-strong);
		border-radius: 8px;
		background: var(--surface);
		color: var(--text);
		box-shadow: 0 12px 40px rgb(0 0 0 / 0.18);
	}
	dialog::backdrop {
		background: light-dark(rgb(31 35 40 / 0.35), rgb(0 0 0 / 0.55));
	}
	.panel {
		display: flex;
		flex-direction: column;
		max-height: calc(100vh - 8rem);
	}
	.field {
		display: flex;
		align-items: center;
		padding-left: 1rem;
		border-bottom: 1px solid var(--border);
	}
	input {
		flex: 1;
		min-width: 0;
		font: inherit;
		font-size: 1.05rem;
		padding: 0.85rem 1rem 0.85rem 0.25rem;
		border: 0;
		background: none;
		color: inherit;
		outline: none;
	}
	.results {
		overflow-y: auto;
		/* Rows sit a little in from the sides, so the picked one doesn't run into the scrollbar. */
		padding: 0.25rem 0.3rem 0.5rem;
		scrollbar-width: thin;
		scrollbar-color: var(--border-strong) transparent;
	}
	.hint {
		margin: 0.6rem 1rem;
		color: var(--muted);
	}
	.group-title {
		margin: 0.6rem 0.7rem 0.2rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--muted);
	}
	.item {
		display: flex;
		gap: 0.75rem;
		align-items: baseline;
		padding: 0.4rem 0.7rem;
		border-radius: 4px;
		color: var(--text);
		text-decoration: none;
	}
	.item.more {
		font-size: var(--fs-sm);
		color: var(--muted);
	}
	.item.active {
		background: var(--accent);
		color: var(--on-accent);
	}
	.item.active :global(.letter) {
		color: var(--on-accent);
		border-color: currentColor;
	}
	/* Forced colors drop the background, so the picked option gets an outline instead. */
	@media (forced-colors: active) {
		.item.active {
			outline: 2px solid Highlight;
			outline-offset: -2px;
		}
		.item.active :global(.icon) {
			color: inherit;
		}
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
		font-variant-numeric: tabular-nums;
		max-width: 45%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.item.active .detail,
	.item.active :global(.icon) {
		color: var(--on-accent);
	}
	.hint :global(.spin) {
		animation: spin 1s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.keys {
		margin: 0;
		padding: 0.45rem 1rem;
		border-top: 1px solid var(--border);
		font-size: 0.8rem;
		color: var(--muted);
	}
	.keys kbd {
		margin-right: 0.15rem;
	}
	.keys kbd + kbd {
		margin-left: 0;
	}
</style>

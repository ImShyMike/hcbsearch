<script lang="ts">
	import { goto } from '$app/navigation';
	import type { Component } from 'svelte';
	import type { QuickGroup } from '../../routes/api/quick/+server.ts';
	import CornerDownRight from '@lucide/svelte/icons/corner-down-right';
	import User from '@lucide/svelte/icons/user';
	import { MODE_ICONS, typeIcon } from '#lib/icons.ts';
	import { GRANT_STATUSES, IS_VALUES, filterToken } from '#lib/search/query.ts';
	import { typeLabel } from '#lib/format.ts';

	let { value = '', placeholder = '' }: { value?: string; placeholder?: string } = $props();

	type Icon = Component<Record<string, unknown>>;
	/** Either a page to open, or text that finishes the filter being typed. */
	interface Suggestion {
		label: string;
		detail: string;
		icon: Icon;
		href?: string;
		fill?: string;
	}

	const TYPES = [
		'card_charge',
		'donation',
		'transfer',
		'invoice',
		'reimbursed_expense',
		'card_grant',
		'ach_transfer',
		'check',
		'check_deposit',
		'wire_transfer',
		'wise_transfer',
		'paypal_transfer',
		'hcb_fee',
		'bank_account_transaction'
	];
	const STATIC: Record<string, string[]> = {
		type: TYPES,
		is: IS_VALUES,
		has: ['receipt', 'comments', 'tag'],
		'grant-status': GRANT_STATUSES
	};
	const GROUP_ICONS: Record<string, Icon> = { 'Go to': CornerDownRight, Organizations: MODE_ICONS.orgs, Users: User };
	const PER_GROUP = 4;

	// svelte-ignore state_referenced_locally
	let q = $state(value);
	let groups = $state<{ title: string; items: Suggestion[] }[]>([]);
	let active = $state(-1);
	let open = $state(false);
	let input = $state<HTMLInputElement>();
	const items = $derived(groups.flatMap((g) => g.items));
	const start = (gi: number) => groups.slice(0, gi).reduce((n, g) => n + g.items.length, 0);

	/** The filter being typed at the end of the box, like "type:don" or "-org:mac". */
	function filterAtEnd(text: string) {
		const m = /(^|\s)(-?)(type|is|has|grant-status|org|user):("?[^\s"]*)$/i.exec(text);
		return m ? { neg: m[2], key: m[3].toLowerCase(), partial: m[4].replace(/^"/, ''), at: m.index + m[1].length } : null;
	}

	const replaceEnd = (at: number, token: string) => `${q.slice(0, at)}${token} `;

	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;

	async function quick(text: string): Promise<QuickGroup[]> {
		controller?.abort();
		controller = new AbortController();
		const res = await fetch(`/api/quick?scope=names&q=${encodeURIComponent(text)}`, { signal: controller.signal });
		return (await res.json()).groups;
	}

	function update() {
		active = -1;
		clearTimeout(timer);
		controller?.abort();
		const f = filterAtEnd(q);

		if (f && STATIC[f.key]) {
			const p = f.partial.toLowerCase();
			const values = STATIC[f.key].filter((v) => v.startsWith(p) && v !== p);
			groups = values.length
				? [
						{
							title: `${f.key}:`,
							items: values.map((v) => ({
								label: `${f.neg}${f.key}:${v}`,
								detail: f.key === 'type' && typeLabel(v) !== v.replace(/_/g, ' ') ? typeLabel(v) : '',
								icon: f.key === 'type' ? typeIcon(v) : CornerDownRight,
								fill: replaceEnd(f.at, `${f.neg}${f.key}:${v}`)
							}))
						}
					]
				: [];
			open = groups.length > 0;
			return;
		}

		// Names to finish an org: or user: filter, or pages to jump to for plain words.
		const text = f ? f.partial : /[:"]/.test(q) ? '' : q.trim();
		if (text.length < 2) {
			groups = [];
			open = false;
			return;
		}
		timer = setTimeout(async () => {
			try {
				const found = await quick(text);
				groups = found
					.filter((g) => (f ? g.title === (f.key === 'org' ? 'Organizations' : 'Users') : g.title in GROUP_ICONS))
					.map((g) => ({
						title: f ? `${f.key}:` : g.title,
						items: g.items.slice(0, PER_GROUP).map((i) => ({
							label: i.label,
							detail: i.detail,
							icon: GROUP_ICONS[g.title],
							...(f
								? { fill: replaceEnd(f.at, `${f.neg}${filterToken(f.key as 'org' | 'user', f.key === 'org' ? i.href.replace('/org/', '') : i.label)}`) }
								: { href: i.href })
						}))
					}));
				active = -1;
				open = groups.length > 0 && document.activeElement === input;
			} catch (e) {
				if ((e as Error).name !== 'AbortError') groups = [];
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
			update();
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

<div class="suggest">
	<input
		bind:this={input}
		bind:value={q}
		type="search"
		name="q"
		{placeholder}
		aria-label="Search"
		autocomplete="off"
		spellcheck="false"
		role="combobox"
		aria-expanded={open}
		aria-controls="suggestions"
		aria-autocomplete="list"
		aria-activedescendant={open && active >= 0 ? `sg-${active}` : undefined}
		oninput={update}
		onfocus={() => (open = groups.length > 0)}
		onblur={() => (open = false)}
		{onkeydown}
	/>
	{#if open}
		<div class="list" id="suggestions" role="listbox" aria-label="Suggestions">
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
							role="option"
							tabindex="-1"
							aria-selected={i === active}
							onmousedown={(e) => e.preventDefault()}
							onclick={() => choose(s)}
							onmousemove={() => (active = i)}
						>
							<span class="label"><s.icon />{s.label}</span>
							{#if s.detail}<span class="detail">{s.detail}</span>{/if}
						</div>
					{/each}
				</div>
			{/each}
		</div>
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
		padding: 0.25rem 0 0.4rem;
		text-align: left;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
	}
	.title {
		margin: 0.5rem 0.9rem 0.15rem;
		font-size: var(--fs-xs);
		font-weight: 600;
		color: var(--muted);
	}
	.item {
		display: flex;
		gap: 0.75rem;
		align-items: baseline;
		padding: 0.4rem 0.9rem;
		cursor: pointer;
	}
	.item.active {
		background: var(--accent);
		color: var(--accent-ink);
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
		color: var(--accent-ink);
	}
</style>

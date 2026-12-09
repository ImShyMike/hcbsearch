<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import JsonLd from '#lib/components/JsonLd.svelte';
	import { page } from '$app/state';
	import SearchView from '#lib/components/SearchView.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import ModeSearch from '#lib/components/ModeSearch.svelte';
	import FeedTable from '#lib/components/FeedTable.svelte';
	import Tabs from '#lib/components/Tabs.svelte';
	import SearchSuggest from '#lib/components/SearchSuggest.svelte';
	import SubjectHeader, { subjectTitle } from '#lib/components/SubjectHeader.svelte';
	import { MODE_ICONS } from '#lib/icons.ts';
	import { SEARCH_MODES, modeHref, type SearchMode } from '#lib/search/modes.ts';
	import { categoryLabel, count, money } from '#lib/format.ts';
	import { liveRefresh } from '#lib/live.svelte.ts';
	let { data } = $props();

	// The front page's recent activity keeps itself current.
	liveRefresh(30_000, () => data.home);

	// The front page fits the window: recent activity shows the rows that fit whole, and always at least a few.
	const MIN_ROWS = 3;
	let recent = $state<HTMLElement | null>(null);
	function fitRows(box: HTMLElement) {
		const rows = [...box.querySelectorAll<HTMLElement>('tbody tr')];
		// Inline, since the phone layout gives rows a display of its own that would beat the hidden attribute.
		for (const r of rows) r.style.display = '';
		// The first few always show whole, even when they're taller than the box's usual minimum.
		box.style.minHeight = '';
		const least = rows[Math.min(MIN_ROWS, rows.length) - 1];
		if (least) {
			const need = least.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
			if (need > box.clientHeight) box.style.minHeight = `${Math.ceil(need)}px`;
		}
		const bottom = box.getBoundingClientRect().bottom;
		const cut = rows.findIndex((r, i) => i >= MIN_ROWS && r.getBoundingClientRect().bottom > bottom + 1);
		if (cut >= 0) for (const r of rows.slice(cut)) r.style.display = 'none';
	}
	$effect(() => {
		const box = recent;
		void data.recent;
		if (!box) return;
		fitRows(box);
		const seen = new ResizeObserver(() => fitRows(box));
		seen.observe(box);
		return () => seen.disconnect();
	});

	const q = $derived(data.home ? '' : (data.result?.params.q ?? data.modeResult?.q ?? ''));
	const subject = $derived(data.home ? null : data.subject);
	const subjectName = $derived(subject ? subjectTitle(subject) : null);
	const title = $derived(
		data.home ? null : [subjectName ?? q, data.mode !== 'transactions' && SEARCH_MODES[data.mode].label].filter(Boolean).join(' · ')
	);

	// Search pages have no visible title, but screen readers jump between headings, so they get a hidden one.
	const heading = $derived.by(() => {
		if (data.home) return '';
		const label = SEARCH_MODES[data.mode].label;
		return q ? `${label} matching “${q}”` : `All ${label.toLowerCase()}`;
	});

	const tabs = $derived.by(() => {
		if (data.home) return [];
		const { mode, names, txnCount } = data;
		return (Object.keys(SEARCH_MODES) as SearchMode[]).map((key) => ({
			// Bare / is the front page, so browsing every transaction needs the mode spelled out.
			href: key === 'transactions' && !q ? '/?mode=transactions' : modeHref(key, q),
			label: SEARCH_MODES[key].label,
			current: key === mode,
			icon: MODE_ICONS[key],
			count: key === 'transactions' ? (names ? txnCount : null) : (names?.counts[key] ?? null)
		}));
	});
</script>

<!-- Result pages change with every search, so only the front page is listed. -->
<Meta {title} description={data.home ? 'Search the public transactions of organizations on HCB.' : null} index={data.home} />
<!-- Transaction searches can be followed in a feed reader. -->
<svelte:head>
	{#if data.home || data.mode === 'transactions'}
		<link rel="alternate" type="application/atom+xml" title={q ? `Transactions matching “${q}”` : 'All transactions'} href={q ? `/feed.atom?q=${encodeURIComponent(q)}` : '/feed.atom'} />
	{/if}
</svelte:head>

{#if data.home}
	<!-- Lets search engines offer a search box for this site under its result. -->
	<JsonLd
		data={{
			'@type': 'WebSite',
			name: 'HCB Search',
			url: `${page.url.origin}/`,
			potentialAction: {
				'@type': 'SearchAction',
				target: { '@type': 'EntryPoint', urlTemplate: `${page.url.origin}/?q={search_term_string}` },
				'query-input': 'required name=search_term_string'
			}
		}}
	/>
	<div class="home">
	<section class="hero">
		<h1>Search public HCB data</h1>
		<form method="GET" action="/" class="searchbar big">
			<SearchSuggest placeholder="Organizations, people, memos, recipients" typeToSearch />
			<button type="submit" class="button">Search</button>
		</form>
		<p class="examples">
			Try <a href="/?q=robotics">robotics</a> or <a href="/?q={encodeURIComponent('type:donation amount:>500')}"><code>type:donation amount:&gt;500</code></a>.
			Browse <a href="/?mode=orgs">all organizations</a> or <a href="/?mode=transactions">every transaction</a>.
		</p>
	</section>

	<section class="recent" bind:this={recent}>
		<div class="recent-head">
			<h2>Recent activity</h2>
			<a href="/feed">Full feed</a>
		</div>
		<FeedTable rows={data.recent} agoFrom={data.now} />
	</section>
	</div>
{:else}
	{#if !subject}<h1 class="visually-hidden">{heading}</h1>{/if}
	<Tabs {tabs} label="Search for" />
	{#if data.modeResult}
		<ModeSearch result={data.modeResult} />
	{:else if data.result}
		{#if subject}<SubjectHeader {subject} />{/if}
		<SearchView result={data.result} base="/">
			{#snippet before()}
				{@const names = data.names}
				{#if names && (names.orgs.length || names.users.length)}
					<div class="top">
						{#if names.orgs.length}
							<section>
								<h2>Organizations</h2>
								<ul>
									{#each names.orgs as o ((o.private ? 'p:' : '') + o.slug)}
										<li>
											<a href={o.private ? `/private/${o.slug}` : `/org/${o.slug}`}><Avatar src={o.logo} name={o.name} kind="org" label={o.name} /></a>
											<span class="meta">{o.private ? 'Transparency mode off' : [o.category && categoryLabel(o.category), o.balance !== null && `${money(o.balance)} balance`].filter(Boolean).join(' · ')}</span>
										</li>
									{/each}
								</ul>
								{#if names.counts.orgs > names.orgs.length}<a href={modeHref('orgs', q)}>See all {count(names.counts.orgs)}</a>{/if}
							</section>
						{/if}
						{#if names.users.length}
							<section>
								<h2>Users</h2>
								<ul>
									{#each names.users as u (u.id)}
										<li>
											<a href="/user/{u.id}"><Avatar src={u.photo} name={u.name} kind="user" label={u.name ?? u.id} /></a>
											<span class="meta">{u.orgs.join(', ')}{#if u.org_count > u.orgs.length}{` and ${count(u.org_count - u.orgs.length)} more`}{/if}</span>
										</li>
									{/each}
								</ul>
								{#if names.counts.users > names.users.length}<a href={modeHref('users', q)}>See all {count(names.counts.users)}</a>{/if}
							</section>
						{/if}
					</div>
					<h2 class="txn-head">Transactions</h2>
				{/if}
			{/snippet}
		</SearchView>
	{/if}
{/if}

<style>
	/* The front page fills the space between header and footer and no more, unless the window is too short for the
	   search and a few rows of recent activity. */
	:global(main:has(> .home)) {
		display: flex;
		flex-direction: column;
		flex: 1 0 0;
		padding-bottom: 1.5rem;
	}
	.home {
		flex: 1 0 0;
		display: flex;
		flex-direction: column;
	}
	.hero {
		flex: none;
		width: 100%;
		max-width: 680px;
		margin: clamp(3.5rem, 13vh, 8rem) auto 3.5rem;
		text-align: center;
	}
	.hero h1 {
		margin-bottom: 1.25rem;
	}
	.big :global(input) {
		font-size: var(--fs-lg);
		padding: 0.75rem 1rem;
	}
	.big .button {
		padding-inline: 1.4rem;
	}
	.examples {
		margin: 0.9rem 0 0;
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	.recent {
		flex: 1 0 0;
		min-height: 15rem;
		overflow: hidden;
		width: 100%;
		max-width: 960px;
		margin: 0 auto;
	}
	.recent-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.recent-head h2 {
		margin-top: 0;
	}
	.top {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 0 2.5rem;
		margin-top: 0.5rem;
	}
	.top h2 {
		margin: 1rem 0 0.4rem;
		font-size: var(--fs-md);
	}
	.top ul {
		list-style: none;
		margin: 0 0 0.4rem;
		padding: 0;
	}
	.top li {
		padding: 0.3rem 0;
		border-bottom: 1px solid var(--border);
	}
	.top li a {
		font-weight: 600;
	}
	.top .meta {
		display: block;
	}
	.top section > a {
		font-size: var(--fs-sm);
	}
	.txn-head {
		margin: 1.75rem 0 0;
	}
	@media (max-width: 720px) {
		.hero {
			margin: 1.5rem auto 2rem;
		}
	}
</style>

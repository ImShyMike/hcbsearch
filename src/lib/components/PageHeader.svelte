<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { img } from '#lib/image.ts';
	import JsonLd from './JsonLd.svelte';

	export interface Figure {
		label: string;
		value: string;
		income?: boolean;
		href?: string;
	}

	let {
		title,
		crumbs = [],
		image = null,
		round = false,
		figures = [],
		badge = null,
		facts,
		lead,
		children
	}: {
		title: string;
		crumbs?: { href: string; label: string }[];
		image?: string | null;
		round?: boolean;
		figures?: Figure[];
		badge?: string | null;
		facts?: Snippet;
		/** Drawn before the title in place of an image, such as a merchant's logo. */
		lead?: Snippet;
		children?: Snippet;
	} = $props();

	// The breadcrumbs again for search engines, ending with this page.
	const trail = $derived(
		crumbs.length
			? {
					'@type': 'BreadcrumbList',
					itemListElement: [...crumbs, { href: page.url.pathname, label: title }].map((c, i) => ({
						'@type': 'ListItem',
						position: i + 1,
						name: c.label,
						item: new URL(c.href, page.url.origin).href
					}))
				}
			: null
	);
</script>

{#if trail}<JsonLd data={trail} />{/if}

<div class="page-head">
	{#if crumbs.length}
		<nav class="crumbs" aria-label="Breadcrumb">
			{#each crumbs as c, i (c.href)}{#if i}<span class="sep" aria-hidden="true">/</span>{/if}<a href={c.href}>{c.label}</a>{/each}
		</nav>
	{/if}
	<div class="title">
		{#if image}<img src={img(image)} alt="" width="48" height="48" class:round />{:else if lead}{@render lead()}{/if}
		<h1>{title}</h1>
		{#if badge}<span class="badge">{badge}</span>{/if}
	</div>
	{#if facts}<div class="facts">{@render facts()}</div>{/if}
	{#if figures.length}
		<dl class="figures">
			{#each figures as f (f.label)}
				<div>
					<dt>{f.label}</dt>
					<dd class:income={f.income}>{#if f.href}<a href={f.href}>{f.value}</a>{:else}{f.value}{/if}</dd>
				</div>
			{/each}
		</dl>
	{/if}
	{@render children?.()}
</div>

<style>
	.page-head {
		margin-bottom: 1.5rem;
	}
	.crumbs {
		font-size: var(--fs-sm);
		color: var(--muted);
		margin-bottom: 0.35rem;
	}
	.sep {
		margin: 0 0.4rem;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	img {
		flex-shrink: 0;
		border-radius: 8px;
		object-fit: cover;
	}
	img.round {
		border-radius: 50%;
	}
	.facts {
		margin-top: 0.4rem;
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	/* Links in a sentence are underlined, so color isn't the only thing that marks them. */
	.facts :global(a) {
		text-decoration: underline;
	}
	.figures {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 2.5rem;
		margin: 1.25rem 0 0;
	}
	.figures div {
		display: flex;
		flex-direction: column-reverse;
	}
	dt {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-size: var(--fs-lg);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	dd.income {
		color: var(--green);
	}
	dd a {
		color: inherit;
		text-decoration: none;
	}
	dd a:hover {
		color: var(--accent-ink);
		text-decoration: underline;
	}
</style>

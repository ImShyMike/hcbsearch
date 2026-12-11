<script lang="ts">
	// The page's <title> plus what search engines and link previews read. Addresses are made
	// absolute from the site's origin (ORIGIN when the server sets it).
	import { page } from '$app/state';
	import { version } from '$app/env';

	let {
		title,
		description = null,
		image = '/og/site',
		index = true,
		keep = []
	}: {
		/** Without the site's name, which is added here. */
		title?: string | null;
		description?: string | null;
		/** A path under /og. */
		image?: string;
		/** False for pages search engines shouldn't list. */
		index?: boolean;
		/** Params that pick what the page is about (?u=, ?org=), kept in the shared address so previews don't fold into the plain page. */
		keep?: string[];
	} = $props();

	const SITE = 'HCB Search';
	// Search results show about this much, so a longer one ends on a whole word.
	const MAX = 200;
	const clipped = $derived(
		description && description.length > MAX ? description.slice(0, MAX).replace(/\s+\S*$/, '') + '…' : description
	);
	const full = $derived(title ? `${title} · ${SITE}` : SITE);
	const origin = $derived(page.url.origin);
	const canonical = $derived(origin + page.url.pathname);
	const shared = $derived.by(() => {
		const params = new URLSearchParams();
		for (const k of keep) {
			const v = page.url.searchParams.get(k);
			if (v) params.set(k, v);
		}
		const q = params.toString();
		return q ? `${canonical}?${q}` : canonical;
	});
	// Link previews keep an image by its address, so each build's cards get their own.
	const imageUrl = $derived(`${origin}${image}?v=${encodeURIComponent(version)}`);
</script>

<svelte:head>
	<title>{full}</title>
	{#if clipped}<meta name="description" content={clipped} />{/if}
	{#if index}<link rel="canonical" href={canonical} />{:else}<meta name="robots" content="noindex" />{/if}
	<meta property="og:site_name" content={SITE} />
	<meta property="og:type" content="website" />
	<meta property="og:title" content={title ?? SITE} />
	{#if clipped}<meta property="og:description" content={clipped} />{/if}
	<meta property="og:url" content={shared} />
	<meta property="og:image" content={imageUrl} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

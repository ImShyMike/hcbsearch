<script lang="ts">
	// schema.org data for search engines, as a <script type="application/ld+json"> in the head.
	// It's data, not code, so the Content-Security-Policy doesn't apply to it.
	let { data }: { data: Record<string, unknown> } = $props();

	// Every "<" is escaped, so no name in the data can close the script element early.
	const json = $derived(JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c'));
	const block = $derived(`<script type="application/ld+json">${json}<` + `/script>`);
</script>

<svelte:head>
	{@html block}
</svelte:head>

<script lang="ts">
	// Any page that 404s or fails, inside the site's header and footer.
	import { page } from '$app/state';
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';

	const title = $derived(page.status === 404 ? 'Not found' : 'Something went wrong');
</script>

<Meta {title} index={false} />

<PageHeader {title} />

<!-- SvelteKit's own message for an unknown address is just "Not Found" again. -->
{#if page.error?.message && page.error.message.toLowerCase() !== title.toLowerCase()}<p>{page.error.message}</p>{/if}
<p><a href="/">Search</a> or go to the <a href="/feed">feed</a>.</p>

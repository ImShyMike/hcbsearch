<script lang="ts">
	// A feed's link. Browsers download a feed instead of showing it, so a click copies its address for a feed reader.
	import Rss from '@lucide/svelte/icons/rss';
	import Check from '@lucide/svelte/icons/check';

	let { href, title }: { href: string; title: string } = $props();
	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function onclick(e: MouseEvent) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab or window: let the browser have it
		e.preventDefault();
		const url = new URL(href, location.href).href;
		try {
			await navigator.clipboard.writeText(url);
			copied = true;
			clearTimeout(timer);
			timer = setTimeout(() => (copied = false), 2000);
		} catch {
			window.open(url, '_blank', 'noopener');
		}
	}
</script>

<a {href} title="{title}. Click to copy its link." data-sveltekit-reload {onclick}
	>{#if copied}<Check size={13} />Link copied{:else}<Rss size={13} />Feed{/if}<span class="visually-hidden" aria-live="polite"
		>{copied ? 'Feed link copied' : ''}</span
	></a
>

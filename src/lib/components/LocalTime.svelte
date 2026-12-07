<script lang="ts">
	// Renders in the viewer's time zone. The server knows it from a cookie (#lib/view.ts);
	// on a first visit, before the cookie is set, it fills in on the client.
	import { page } from '$app/state';
	import type { View } from '#lib/view.ts';

	let { at, withDate = false }: { at: Date | string; withDate?: boolean } = $props();

	const iso = $derived(new Date(at).toISOString());

	function format(timeZone?: string, locale?: string) {
		const d = new Date(at);
		return withDate
			? d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone })
			: d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone });
	}

	const view = $derived(page.data.view as View | undefined);
	const rendered = $derived(view?.tz && view.locale ? format(view.tz, view.locale) : '');
	let live = $state<string | null>(null);
	$effect(() => {
		live = format();
	});
</script>

<time datetime={iso} title={iso}>{live ?? rendered}</time>

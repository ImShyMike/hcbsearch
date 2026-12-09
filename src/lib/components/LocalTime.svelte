<script lang="ts">
	// Renders in the viewer's time zone. The server knows it from a cookie (#lib/view.ts);
	// on a first visit, before the cookie is set, it fills in on the client.
	import { page } from '$app/state';
	import type { View } from '#lib/view.ts';
	import { hoverTime } from '#lib/timecard.svelte.ts';

	/** dateOnly: just the day it was in the viewer's time zone. hover: false when something around it already opens the time card. */
	let {
		at,
		withDate = false,
		dateOnly = false,
		hover = true
	}: { at: Date | string; withDate?: boolean; dateOnly?: boolean; hover?: boolean } = $props();

	const iso = $derived(new Date(at).toISOString());

	function format(timeZone?: string, locale?: string) {
		const d = new Date(at);
		if (dateOnly) return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric', timeZone });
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

<time datetime={iso} {...hover ? hoverTime(at) : {}}>{live ?? rendered}</time>

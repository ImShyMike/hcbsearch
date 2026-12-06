<script lang="ts">
	// "8s ago" that keeps itself current. It wakes up only when its text would
	// change: every second while it's in seconds, at the next minute while it's
	// in minutes, and so on. Elapsed time is measured on the server's clock
	// (serverNow is when the page data was made), so a skewed local clock
	// doesn't matter.
	import { agoLabel, msUntilAgoChanges } from '#lib/format.ts';

	let { at, serverNow }: { at: Date | string | null; serverNow: Date | string } = $props();

	const ms = (d: Date | string) => new Date(d).getTime();
	const rendered = $derived(at ? agoLabel(ms(serverNow) - ms(at)) : 'never');
	let live = $state<string | null>(null);

	$effect(() => {
		if (!at) {
			live = null;
			return;
		}
		const offset = ms(serverNow) - Date.now();
		const start = ms(at);
		let timer: ReturnType<typeof setTimeout>;
		const update = () => {
			const elapsed = Date.now() + offset - start;
			live = agoLabel(elapsed);
			// A few ms late, so the boundary has surely passed.
			timer = setTimeout(update, msUntilAgoChanges(elapsed) + 5);
		};
		update();
		return () => clearTimeout(timer);
	});
</script>

{#if at}<time datetime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{live ?? rendered}</time>{:else}never{/if}

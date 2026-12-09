<script lang="ts">
	// "8s ago" that keeps itself current. It wakes up only when its text would
	// change (every second while it's in seconds, at the next minute while it's
	// in minutes...), on a shared clock, so all the second counters tick together.
	// Times are measured on the server's clock (serverNow is when the page data
	// was made), so a skewed local clock doesn't matter.
	import { clockNow, syncClock, wakeAt } from '#lib/clock.ts';
	import { agoLabel, msUntilAgoChanges } from '#lib/format.ts';
	import { hoverTime } from '#lib/timecard.svelte.ts';

	let { at, serverNow }: { at: Date | string | null; serverNow: Date | string } = $props();

	const ms = (d: Date | string) => new Date(d).getTime();
	const rendered = $derived(at ? agoLabel(ms(serverNow) - ms(at)) : 'never');
	let live = $state<string | null>(null);

	$effect(() => {
		if (!at) {
			live = null;
			return;
		}
		syncClock(serverNow);
		const start = ms(at);
		let cancel = () => {};
		const update = () => {
			const now = clockNow();
			const elapsed = now - start;
			live = agoLabel(elapsed);
			cancel = wakeAt(now + msUntilAgoChanges(elapsed), update);
		};
		update();
		return () => cancel();
	});
</script>

{#if at}<time datetime={new Date(at).toISOString()} {...hoverTime(at)}>{live ?? rendered}</time>{:else}never{/if}

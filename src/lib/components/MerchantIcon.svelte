<script lang="ts">
	// A merchant's logo in the text color around it, so it works on light and dark. Nothing when there's no logo.
	import { merchantIcon } from '#lib/merchant-icon.ts';

	let {
		name,
		size = 16,
		hold = false
	}: {
		name: string | null | undefined;
		size?: number;
		/** Keep the room when there's no logo, so names in a list line up. */
		hold?: boolean;
	} = $props();
	const src = $derived(merchantIcon(name));
</script>

{#if src}<span class="icon" style:--src="url({src})" style:--size="{size}px" aria-hidden="true"></span
	>{:else if hold}<span class="icon none" style:--size="{size}px" aria-hidden="true"></span>{/if}

<style>
	.icon {
		display: inline-block;
		flex: none;
		width: var(--size);
		height: var(--size);
		background: currentColor;
		mask: var(--src) center / contain no-repeat;
		vertical-align: -0.15em;
		margin-right: 0.4em;
	}
	.none {
		background: none;
	}
</style>

<script lang="ts">
	// An org's logo (a rounded square, or its first letter when it has none) or a person's photo (a circle).
	import { img } from '#lib/image.ts';

	/** With label, the name to show after the avatar: its first word stays on the avatar's line when the name wraps. */
	let {
		src,
		name,
		kind,
		size = 18,
		label = null
	}: { src: string | null; name: string | null; kind: 'org' | 'user'; size?: number; label?: string | null } = $props();
	const letter = $derived((name ?? '').trim().charAt(0).toUpperCase());
	// Centered on the text's capital letters, whatever the text size.
	const align = $derived(`calc(0.36em - ${size / 2}px)`);
	const words = $derived(label === null ? null : (label.match(/^(\S*)(.*)$/s) ?? ['', label, '']));
</script>

{#snippet mark()}{#if src}
	<img class="avatar {kind}" src={img(src)} alt="" width={size} height={size} loading="lazy" style:vertical-align={align} />
{:else if kind === 'org' && letter}
	<!-- The letter's smaller size sits on an inner block, so the outer one's em spacing matches the images',
	     and the letter centers in a line of its own size instead of sitting on the row's baseline. -->
	<span
		class="avatar org letter"
		style:width="{size}px"
		style:height="{size}px"
		style:vertical-align={align}
		aria-hidden="true"><span style:font-size="{Math.round(size * 0.55)}px" style:line-height="{size - 2}px">{letter}</span></span
	>
{/if}{/snippet}

<!-- A table column can't narrow past the avatar and first word together, so the avatar never ends up alone on its line. -->
{#if words}<span class="glued">{@render mark()}{words[1]}</span>{words[2]}{:else}{@render mark()}{/if}

<style>
	.glued {
		white-space: nowrap;
	}
	.avatar {
		display: inline-block;
		flex-shrink: 0;
		margin-right: 0.4em;
		object-fit: cover;
	}
	.org {
		border-radius: 4px;
	}
	.user {
		border-radius: 50%;
	}
	/* Hidden overflow puts its baseline at the bottom edge, like an image's, so both line up the same way. */
	.letter {
		overflow: hidden;
		box-sizing: border-box;
		border: 1px solid var(--border-strong);
		color: var(--muted);
		font-weight: 600;
		text-align: center;
	}
	.letter span {
		display: block;
	}
</style>

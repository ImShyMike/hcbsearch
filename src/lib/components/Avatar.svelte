<script lang="ts">
	// An org's logo (a rounded square, or its first letter when it has none) or a person's photo (a circle).
	import { img } from '#lib/image.ts';

	let { src, name, kind, size = 18 }: { src: string | null; name: string | null; kind: 'org' | 'user'; size?: number } = $props();
	const letter = $derived((name ?? '').trim().charAt(0).toUpperCase());
</script>

{#if src}
	<img class="avatar {kind}" src={img(src)} alt="" width={size} height={size} loading="lazy" />
{:else if kind === 'org' && letter}
	<span class="avatar org letter" style:width="{size}px" style:height="{size}px" style:font-size="{Math.round(size * 0.55)}px" aria-hidden="true">{letter}</span>
{/if}

<style>
	.avatar {
		display: inline-block;
		flex-shrink: 0;
		margin-right: 0.4em;
		vertical-align: -0.3em;
		object-fit: cover;
	}
	.org {
		border-radius: 4px;
	}
	.user {
		border-radius: 50%;
	}
	.letter {
		display: inline-grid;
		place-items: center;
		box-sizing: border-box;
		border: 1px solid var(--border-strong);
		color: var(--muted);
		font-weight: 600;
		line-height: 1;
	}
</style>

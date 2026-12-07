<script lang="ts">
	import { img } from '#lib/image.ts';

	// A person's name with their HCB photo, linking to their page when we know who they are.
	let { id, name, photo = null }: { id: string | null; name: string | null; photo?: string | null } = $props();
</script>

{#if id}
	<a class="user" href="/user/{id}">{#if photo}<img src={img(photo)} alt="" width="18" height="18" loading="lazy" />{/if}{name ?? id}</a>
{:else if name}
	<span class="user">{name}</span>
{/if}

<style>
	.user {
		white-space: nowrap;
	}
	img {
		width: 18px;
		height: 18px;
		margin-right: 0.35em;
		border-radius: 50%;
		object-fit: cover;
		vertical-align: -0.3em;
	}
</style>

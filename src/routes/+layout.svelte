<script lang="ts">
	import '../app.css';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	let { data, children } = $props();
</script>

<header>
	<a href="/" class="name">HCB Search</a>
	<span class="note">Public Hack Club organizations on HCB</span>
	<a href="/feed" class="status">Feed</a>
	<a href="/graph" class="status">Money between orgs</a>
	<a href="/stats" class="status">Stats</a>
	<a href="/status" class="status">Status</a>
	<CommandPalette />
</header>
{#if data.stale.length}
	<p class="stale">{data.stale.join(' and ')} may be out of date. <a href="/status">Status</a></p>
{/if}
<main>
	{@render children()}
</main>

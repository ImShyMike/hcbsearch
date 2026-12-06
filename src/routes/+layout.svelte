<script lang="ts">
	import '../app.css';
	let { children } = $props();
</script>

<header>
	<a href="/" class="name">HCB Search</a>
	<span class="note">Public Hack Club organizations on HCB</span>
	<a href="/graph" class="status">Money between orgs</a>
	<a href="/status" class="status">Status</a>
</header>
<main>
	{@render children()}
</main>

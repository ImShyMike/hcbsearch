<script lang="ts">
	import SearchView from '#lib/components/SearchView.svelte';
	let { data } = $props();
	const user = $derived(data.user);
</script>

<svelte:head><title>{user.full_name ?? user.id} · HCB Search</title></svelte:head>

<div class="head">
	{#if user.photo}<img src={user.photo} alt="" width="48" height="48" />{/if}
	<div>
		<h1>{user.full_name ?? user.id}</h1>
		{#if data.orgs.length}
			<p class="orgs">
				Member of
				{#each data.orgs as o, i}<a href="/org/{o.slug}">{o.name}</a>{i < data.orgs.length - 1 ? ', ' : ''}{/each}
			</p>
		{/if}
	</div>
</div>

<SearchView result={data.result} base="/user/{user.id}" placeholder="Search {user.full_name ?? 'this user'}'s transactions" hide={['user']} />

<style>
	.head {
		display: flex;
		gap: 1rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	img {
		border-radius: 50%;
	}
	h1 {
		margin: 0;
		font-size: 1.5rem;
	}
	.orgs {
		margin: 0.15rem 0 0;
		color: var(--muted);
	}
</style>

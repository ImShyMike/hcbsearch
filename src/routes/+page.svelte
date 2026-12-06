<script lang="ts">
	import SearchView from '#lib/components/SearchView.svelte';
	let { data } = $props();
</script>

<svelte:head>
	<title>{data.result.params.q ? `${data.result.params.q} · HCB Search` : 'HCB Search'}</title>
</svelte:head>

<SearchView result={data.result} base="/" />

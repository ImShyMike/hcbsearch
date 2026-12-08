<script lang="ts">
	import SpendingPage from '#lib/components/SpendingPage.svelte';
	let { data } = $props();
</script>

<SpendingPage subject={data.subject} unit={data.unit} months={data.months} merchants={data.merchants} result={data.result} />

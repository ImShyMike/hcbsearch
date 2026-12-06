<script lang="ts">
	// Renders in the viewer's time zone, so it only fills in on the client.
	let { at, withDate = false }: { at: Date | string; withDate?: boolean } = $props();
	let text = $state('');
	const iso = $derived(new Date(at).toISOString());
	$effect(() => {
		const d = new Date(at);
		text = withDate
			? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
			: d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	});
</script>

<time datetime={iso} title={iso}>{text}</time>

<script lang="ts">
	// "+300 since last update, about 3h left", from the values seen on earlier refreshes.
	import { count } from '#lib/format.ts';
	import { durationLabel, eta, lastChange, type Sample } from '#lib/progress.ts';

	let { samples, total = null }: { samples: Sample[]; total?: number | null } = $props();

	const change = $derived(lastChange(samples));
	const left = $derived(total === null ? null : eta(samples, total));
	const parts = $derived(
		[
			change === null || left?.kind === 'done' ? null : `${change < 0 ? '−' : '+'}${count(Math.abs(change))} since last update`,
			!left
				? null
				: left.kind === 'done'
					? 'done'
					: left.kind === 'measuring'
						? 'measuring speed for an ETA'
						: left.kind === 'stalled'
							? 'no progress in the last few minutes'
							: `${durationLabel(left.ms)} left`
		].filter(Boolean)
	);
</script>

{#if samples.length && parts.length}<span class="note">{parts.join(', ')}</span>{/if}

<style>
	.note {
		color: var(--muted);
		font-size: 0.875rem;
		margin-left: 0.25rem;
	}
</style>

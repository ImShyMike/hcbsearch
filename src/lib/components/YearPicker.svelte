<script lang="ts">
	// Picks what the per-day charts show: the last 12 months, or one calendar year.
	let { years, year, href }: { years: number[]; year: number | null; href: (year: number | null) => string } = $props();

	const options = $derived([{ year: null, label: 'Last 12 months' }, ...years.map((y) => ({ year: y, label: String(y) }))]);
</script>

{#if years.length}
	<nav class="years" aria-label="Year">
		{#each options as o (o.label)}
			<a href={href(o.year)} aria-current={o.year === year ? 'page' : undefined} data-sveltekit-reset="false">{o.label}</a>
		{/each}
	</nav>
{/if}

<style>
	.years {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		font-size: var(--fs-sm);
	}
	a {
		color: var(--muted);
		text-decoration: none;
		border-bottom: 2px solid transparent;
		font-variant-numeric: tabular-nums;
	}
	a:hover {
		color: var(--text);
		border-bottom-color: var(--border-strong);
	}
	a[aria-current='page'] {
		color: var(--text);
		font-weight: 600;
		border-bottom-color: var(--accent-ink);
	}
</style>

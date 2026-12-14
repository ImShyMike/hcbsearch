<script lang="ts">
	import type { SearchMode } from '#lib/search/modes.ts';
	import { FILTERS } from '#lib/search/syntax.ts';

	// scoped: a search inside one page (an org, a card...), which can't switch to another kind with in:.
	let { mode = 'transactions', scoped = false }: { mode?: SearchMode; scoped?: boolean } = $props();
	const filters = $derived(FILTERS[mode].filter((f) => !(scoped && f.key === 'in')));
	const TEXT: Record<SearchMode, [string, string]> = {
		transactions: ['pizza', 'Memo, user, recipient, donor or organization name'],
		orgs: ['robotics', 'Name or description'],
		users: ['sam', 'Name'],
		cards: ['jane', 'Card name or owner'],
		grants: ['stickers', 'Recipient or purpose'],
		records: ['acme', 'Who it was for, its purpose, or the organization'],
		activity: ['acme', 'Person or organization name']
	};
	const REPEAT: Record<SearchMode, string> = {
		transactions: 'org:, user:, type:, to:, from:, memo:, merchant:, sponsor:, tag: or category:',
		orgs: 'category:, country:, continent:, parent: or creator:',
		users: 'org:',
		cards: 'status: or type:',
		grants: 'status:',
		records: 'org:, user:, type: or status:',
		activity: 'org:, user: or kind:'
	};
</script>

<details>
	<summary>Search syntax</summary>
	<table>
		<tbody>
			<tr><td><code>{TEXT[mode][0]}</code></td><td>{TEXT[mode][1]}</td></tr>
			{#if mode === 'transactions'}<tr><td><code>"grant to"</code></td><td>Exact phrase</td></tr>{/if}
			{#each filters as f (f.key)}
				<tr><td><code>{f.example}</code></td><td>{f.hint}</td></tr>
			{/each}
			<tr><td><code>-{filters.find((f) => f.key !== 'in')?.example}</code></td><td>Leaves out matches</td></tr>
		</tbody>
	</table>
	<p>Repeating {REPEAT[mode]} matches any of the values. Everything else must all match.</p>
</details>

<style>
	details {
		margin-top: 0.4rem;
		font-size: 0.85rem;
		color: var(--muted);
	}
	summary {
		cursor: pointer;
		width: fit-content;
	}
	table {
		margin-top: 0.5rem;
		border-collapse: collapse;
	}
	td {
		padding: 0.2rem 1rem 0.2rem 0;
		vertical-align: top;
	}
	td:first-child {
		white-space: nowrap;
	}
	code {
		font-size: 0.8rem;
		color: var(--text);
	}
	p {
		margin: 0.5rem 0 0;
	}
	@media (max-width: 720px) {
		tr,
		td {
			display: block;
		}
		tr {
			padding: 0.3rem 0;
			border-bottom: 1px solid var(--border);
		}
		td {
			padding: 0;
			border: 0;
		}
		td:first-child {
			white-space: normal;
		}
	}
</style>

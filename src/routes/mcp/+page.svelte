<script lang="ts">
	// What a browser gets at /mcp. MCP clients ask for JSON there, so they reach +server.ts instead.
	import { page } from '$app/state';
	import Meta from '#lib/components/Meta.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';

	const address = $derived(`${page.url.origin}/mcp`);

	const tools: [string, string][] = [
		['search', 'Everything at once: organizations, people, merchants and transactions'],
		['search_transactions', 'Transactions, with the same filters as the search box'],
		['search_orgs, search_users, search_cards, search_card_grants, search_merchants', 'One kind of thing'],
		['resolve', 'What an HCB ID or link is'],
		['get_org, org_cashflow, org_breakdown', 'One organization, its money per month, and where its money comes from and goes'],
		['org_donors, org_sponsors', 'Its donors and sponsors'],
		['org_grants, org_cards, org_payments, org_members, org_activity', 'Its card grants, cards, payments, team and recent activity'],
		['money_flow, compare_orgs, leaderboard', 'Transfers between organizations, side by side figures, top organizations'],
		['get_private_org', 'An organization with transparency mode off, from its transfers with public ones'],
		['merchant, stats, feed', 'Spending at a merchant, totals across HCB, what just happened'],
		['list_tags', 'Tags and spending categories to filter transactions by'],
		['get_transaction, get_card, get_card_grant, get_user', 'One transaction, card, card grant or person'],
		['data_freshness', 'When the data was last checked']
	];
</script>

<Meta title="MCP server" description="Ask an AI assistant about the public finances of organizations on HCB." image="/og/page/mcp" />

<PageHeader title="MCP server" />

<p>Ask an AI assistant about the public finances of organizations on HCB. It has the same data as this site, and it can't change anything. No sign-in needed.</p>

<h2>Address</h2>
<pre><code>{address}</code></pre>

<h2>Claude Code</h2>
<pre><code>claude mcp add --transport http hcb-search {address}</code></pre>

<h2>Other apps</h2>
<p>Add a remote MCP server with the address above. In Claude, that's Settings, Connectors, Add custom connector.</p>

<h2>Tools</h2>
<table>
	<tbody>
		{#each tools as [names, what] (names)}
			<tr><td><code>{names}</code></td><td>{what}</td></tr>
		{/each}
	</tbody>
</table>

<style>
	p {
		max-width: 65ch;
	}
	/* Wrapped rather than scrolled sideways, so the keyboard can reach all of it. */
	pre {
		margin: 0;
		padding: 0.75rem 1rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 6px;
	}
	td {
		padding: 0.4rem 1rem 0.4rem 0;
		vertical-align: top;
	}
	td:first-child {
		width: 45%;
	}
	@media (max-width: 720px) {
		tr,
		td {
			display: block;
			width: auto;
		}
		tr {
			padding: 0.4rem 0;
			border-bottom: 1px solid var(--border);
		}
		td,
		td:first-child {
			padding: 0;
			width: auto;
			border: 0;
		}
	}
</style>

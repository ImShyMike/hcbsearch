<script lang="ts">
	import type { SearchMode } from '#lib/search/modes.ts';

	let { mode = 'transactions' }: { mode?: SearchMode } = $props();
</script>

<details>
	<summary>Search syntax</summary>
	{#if mode === 'orgs'}
	<table>
		<tbody>
			<tr><td><code>robotics</code></td><td>Name or description</td></tr>
			<tr><td><code>is:frozen</code> <code>is:unlisted</code></td><td>Funds frozen by HCB, or public on HCB but not in its directory</td></tr>
			<tr><td><code>category:robotics_team</code> <code>country:"United States"</code> <code>continent:europe</code></td><td>Category, country or continent, <code>none</code> for organizations without one</td></tr>
			<tr><td><code>balance:&gt;1000</code> <code>raised:10000..</code></td><td>Balance or total raised, in dollars</td></tr>
			<tr><td><code>transactions:&lt;10</code></td><td>Number of transactions</td></tr>
			<tr><td><code>-is:frozen</code></td><td>Leaves out matches</td></tr>
		</tbody>
	</table>
	<p>Repeating <code>category:</code>, <code>country:</code> or <code>continent:</code> matches any of the values. Everything else must all match.</p>
	{:else if mode === 'users'}
	<table>
		<tbody>
			<tr><td><code>sam</code></td><td>Name</td></tr>
			<tr><td><code>org:hq</code></td><td>On an organization's team or with transactions there, by slug, name or <code>org_</code> ID</td></tr>
			<tr><td><code>-org:hq</code></td><td>Leaves out matches</td></tr>
		</tbody>
	</table>
	<p>Repeating <code>org:</code> matches any of them.</p>
	{:else if mode === 'cards'}
	<table>
		<tbody>
			<tr><td><code>jane</code></td><td>Card name or owner</td></tr>
			<tr><td><code>status:active</code></td><td>active, frozen, canceled or inactive</td></tr>
			<tr><td><code>type:physical</code></td><td>virtual or physical</td></tr>
			<tr><td><code>-status:canceled</code></td><td>Leaves out matches</td></tr>
		</tbody>
	</table>
	<p>Repeating <code>status:</code> or <code>type:</code> matches any of the values.</p>
	{:else if mode === 'grants'}
	<table>
		<tbody>
			<tr><td><code>stickers</code></td><td>Recipient or purpose</td></tr>
			<tr><td><code>status:active</code></td><td>active, invited, returned, expired, converted, frozen or fraudulent</td></tr>
			<tr><td><code>amount:&gt;100</code> <code>amount:10..50</code></td><td>Amount given, in dollars</td></tr>
			<tr><td><code>-status:expired</code></td><td>Leaves out matches</td></tr>
		</tbody>
	</table>
	<p>Repeating <code>status:</code> matches any of the values.</p>
	{:else}
	<table>
		<tbody>
			<tr><td><code>pizza</code></td><td>Memo, user, recipient, donor or organization name</td></tr>
			<tr><td><code>"grant to"</code></td><td>Exact phrase</td></tr>
			<tr><td><code>memo:uber</code></td><td>Memo only</td></tr>
			<tr><td><code>merchant:jlcpcb</code></td><td>Card transactions at a merchant, however its name is spelled</td></tr>
			<tr><td><code>sponsor:"jane street"</code></td><td>Paid invoices from a sponsor, by its exact name</td></tr>
			<tr><td><code>user:"zach latta"</code></td><td>User name or <code>usr_</code> ID</td></tr>
			<tr><td><code>to:airtable</code> <code>from:acme</code></td><td>Recipient, or donor, sponsor or sending organization</td></tr>
			<tr><td><code>org:hq</code></td><td>Organization slug, name or <code>org_</code> ID</td></tr>
			<tr><td><code>type:donation</code></td><td>card_charge, transfer, donation, invoice, ach_transfer, wise_transfer, card_grant and more</td></tr>
			<tr><td><code>amount:50</code> <code>amount:&gt;50</code> <code>amount:10..100</code></td><td>Dollars, ignoring sign</td></tr>
			<tr><td><code>after:2026-11-01</code> <code>before:2026</code> <code>on:2026-11</code></td><td>Date, inclusive</td></tr>
			<tr><td><code>is:pending</code> <code>is:income</code> <code>is:expense</code> <code>is:anonymous</code> <code>is:deleted</code> <code>is:never-settled</code> <code>is:feed</code></td><td>Status, direction, anonymous donations, rows HCB removed or card transactions that never settled (both hidden otherwise), or spending seen only in HCB's activity feed, mostly card grants (<code>-is:feed</code> to hide them)</td></tr>
			<tr><td><code>is:canceled</code></td><td>Canceled card grants: the row that sent the grant and the transfer that returned the rest (<code>-is:canceled</code> to hide both)</td></tr>
			<tr><td><code>is:recurring</code></td><td>Monthly donations</td></tr>
			<tr><td><code>is:missing-receipt</code></td><td>HCB requires a receipt and there isn't one yet</td></tr>
			<tr><td><code>has:receipt</code> <code>has:comments</code> <code>tag:food</code> <code>category:shipping-postage</code></td><td>Receipts, comments, tags, categories (from HCB's CSV export, small orgs only)</td></tr>
			<tr><td><code>grant:3OIn1m</code></td><td>A card grant's spending, by the ID in its HCB link</td></tr>
			<tr><td><code>card:crd_0Xh1rE</code></td><td>Transactions on one card</td></tr>
			<tr><td><code>grant-status:active</code></td><td>Spending of card grants with that status: active, invited, returned, expired, converted, frozen or fraudulent</td></tr>
			<tr><td><code>-type:transfer</code></td><td>Leaves out matches</td></tr>
		</tbody>
	</table>
	<p>Repeating <code>org:</code>, <code>user:</code>, <code>type:</code>, <code>to:</code>, <code>from:</code>, <code>memo:</code>, <code>merchant:</code>, <code>sponsor:</code>, <code>tag:</code> or <code>category:</code> matches any of the values. Everything else must all match.</p>
	{/if}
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

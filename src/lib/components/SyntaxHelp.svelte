<script lang="ts">
</script>

<details>
	<summary>Search syntax</summary>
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
			<tr><td><code>is:pending</code> <code>is:income</code> <code>is:expense</code> <code>is:anonymous</code> <code>is:deleted</code> <code>is:feed</code></td><td>Status, direction, anonymous donations, rows HCB removed (hidden otherwise), or spending seen only in HCB's activity feed, mostly card grants (<code>-is:feed</code> to hide them)</td></tr>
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

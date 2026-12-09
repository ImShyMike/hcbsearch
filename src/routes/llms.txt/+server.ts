// /llms.txt (llmstxt.org): what this site is and how a language model can use it.
import { SYNTAX } from '#lib/server/mcp/find.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const o = url.origin;
	const body = `# HCB Search

> Search and browse the public finances of organizations on HCB, Hack Club's fiscal sponsorship platform: transactions, donors, sponsors, card grants, merchants and money moved between organizations. Copied from HCB's public transparency pages. Not affiliated with HCB.

Money is in US dollars, and negative amounts left the organization. Only organizations with transparency mode on are here, since that makes their finances public. The data can be a day or two behind HCB; new activity shows up within minutes.

## MCP server

The best way for a model to use the data: read-only tools that return JSON, no sign-in.

- [MCP server](${o}/mcp): Streamable HTTP at ${o}/mcp. Start with the search tool, then get_org, search_transactions, org_breakdown, money_flow and the rest.

## Pages

- [Search](${o}/?q=pizza): transactions matching a query, with totals by organization, type and month. Add &mode=orgs, users, cards or grants for other kinds, &mode=records for payments and invoices that never became a transaction, or &mode=activity for the activity feed.
- [Organization](${o}/org/hq): /org/<slug>, the same slug as hcb.hackclub.com/<slug>. Tabs with ?tab=charts, grants, cards, payments, donors, sponsors, members, activity, suborgs or records (payments that failed or never reached the ledger).
- [Transaction](${o}/txn/txn_brHJXOA): /txn/<txn_ ID>, with its linked records.
- Person, card and card grant: /user/<usr_ ID>, /card/<crd_ ID> and /grant/<grant ID>, with their spending and transactions.
- Private organization: /private/<slug>, an organization with transparency mode off on HCB. Its own transactions aren't public, so only its transfers with public organizations are shown.
- [Merchant](${o}/merchant/amazon): /merchant/<name>, card spending at one merchant.
- [Merchants](${o}/merchants): where organizations spend with their cards.
- [Stats](${o}/stats): totals across all organizations.
- [Rankings](${o}/rankings): organizations ranked by money raised, spending, transactions or balance, by year, category or country.
- [Transfers](${o}/transfers): money moved between organizations.
- [Feed](${o}/feed): what just happened, newest first.
- Atom feeds of new transactions: ${o}/feed.atom (add ?q= for a search), /org/<slug>/feed.atom and /merchant/<name>/feed.atom.
- HCB links work here too: swap hcb.hackclub.com for ${o} in any HCB link, or put an HCB ID after the slash (${o}/<ID>), and it redirects to the page here.

## Search syntax

${SYNTAX}

## Optional

- [Sitemap](${o}/sitemap.xml): every organization and the most used merchants.
`;
	return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
};

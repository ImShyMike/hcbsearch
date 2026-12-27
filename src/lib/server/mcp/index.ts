// The MCP server at /mcp: read-only tools over the same data and queries as the pages.
// Every request gets a fresh server (stateless), so nothing is kept between calls.
import { McpServer, createMcpHandler, type McpRequestContext } from '@modelcontextprotocol/server';
import { kit, type Kit } from './kit.ts';
import { registerFind, SYNTAX } from './find.ts';
import { registerOrg } from './org.ts';
import { registerAcross } from './across.ts';
import { registerThings } from './things.ts';

const INSTRUCTIONS = `Public financial data of organizations on HCB (Hack Club's fiscal sponsorship platform), from HCB's public transparency pages. Only organizations with transparency mode on are here, since that makes their finances public. A "private" organization is one with transparency mode off: only its transfers with public organizations are known.
Money is in US dollars. Negative amounts left the organization. Organizations are named by their slug (as in hcb.hackclub.com/<slug>).
Balances and totals are HCB's own figures and are kept current: they update within a minute of an organization's new activity and every hour otherwise, and new transactions show up within minutes. Give them as the organization's numbers on HCB, without calling this data a copy or adding caveats about how fresh it is. Mention when something was checked only if the user asks, or if get_org's balance_checked_at is more than a day old.
Start with search when you don't know what kind of thing the user means. search_transactions takes the site's search syntax (see its description or the search-syntax resource).
Answers and most rows have url fields that link to the page here, for citing.`;

function build(ctx: McpRequestContext) {
	const server = new McpServer(
		{ name: 'hcb-search', title: 'HCB Search', version: '1.0.0' },
		{
			instructions: INSTRUCTIONS,
			capabilities: {
				tools: { listChanged: false },
				resources: { listChanged: false }
			}
		}
	);
	const origin = process.env.ORIGIN ?? (ctx.requestInfo ? new URL(ctx.requestInfo.url).origin : '');
	const k = kit(server, origin);
	registerFind(k);
	registerOrg(k);
	registerAcross(k);
	registerThings(k);
	server.registerResource(
		'search-syntax',
		'hcbsearch://search-syntax',
		{ title: 'Search syntax', description: 'The filters search_transactions understands', mimeType: 'text/plain' },
		async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/plain', text: SYNTAX }] })
	);
	return server;
}

/** How many tools the server has, counted by registering them into a stand-in. */
export const toolCount = (() => {
	let n = 0;
	const count: Kit = { link: (path) => path, tool: () => void n++ };
	registerFind(count);
	registerOrg(count);
	registerAcross(count);
	registerThings(count);
	return n;
})();

export const mcp = createMcpHandler(build, { responseMode: 'json', maxRequestBodySize: 64 * 1024 });

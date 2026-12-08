// The MCP server at /mcp: read-only tools over the same data and queries as the pages.
// Every request gets a fresh server (stateless), so nothing is kept between calls.
import { McpServer, createMcpHandler, type McpRequestContext } from '@modelcontextprotocol/server';
import { kit } from './kit.ts';
import { registerFind, SYNTAX } from './find.ts';
import { registerOrg } from './org.ts';
import { registerAcross } from './across.ts';
import { registerThings } from './things.ts';

const INSTRUCTIONS = `Public financial data of organizations on HCB (Hack Club's fiscal sponsorship platform), copied from HCB's public transparency pages. Not affiliated with HCB. Only organizations with transparency mode on are here, since that makes their finances public. A "private" organization is one with transparency mode off: only its transfers with public organizations are known.
Money is in US dollars. Negative amounts left the organization. Organizations are named by their slug (as in hcb.hackclub.com/<slug>).
Data can be a day or two behind HCB (new activity shows up within minutes): get_org and data_freshness say when it was last checked.
Start with search when you don't know what kind of thing the user means. search_transactions takes the site's search syntax (see its description or the search-syntax resource).
Answers and most rows have url fields that link to the page here, for citing.`;

function build(ctx: McpRequestContext) {
	const server = new McpServer({ name: 'hcb-search', title: 'HCB Search', version: '1.0.0' }, { instructions: INSTRUCTIONS });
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

export const mcp = createMcpHandler(build, { responseMode: 'json', maxRequestBodySize: 64 * 1024 });

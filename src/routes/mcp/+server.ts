import { mcp } from '#lib/server/mcp/index.ts';
import type { RequestHandler } from './$types';

const handle: RequestHandler = ({ request }) => mcp.fetch(request);
export const GET = handle;
export const POST = handle;
export const DELETE = handle;

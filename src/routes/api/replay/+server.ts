// The HCB replay's data, packed (see #lib/server/replay.ts). It's the same for everyone and changes slowly.
import { replayJson } from '#lib/server/replay.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () =>
	new Response(await replayJson(), {
		headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600', 'x-robots-tag': 'noindex' }
	});

// For a host's health checks: 200 while the app can reach its database, 503 when it can't or while
// it's still loading its slow pages after a start.
import { sql } from '#lib/server/db.ts';
import { warming } from '#lib/server/ready.ts';
import type { RequestHandler } from './$types';

const headers = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };

export const GET: RequestHandler = async () => {
	if (warming()) return new Response('warming up\n', { status: 503, headers });
	try {
		await sql`select 1`;
		return new Response('ok\n', { headers });
	} catch {
		return new Response('database unreachable\n', { status: 503, headers });
	}
};

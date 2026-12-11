// A merchant logo from yellow_pages, stored by the worker.
import { error } from '@sveltejs/kit';
import { merchantIconSvg } from '#lib/server/merchant-icons.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const svg = /^[a-z0-9._-]{1,80}$/.test(params.file) ? await merchantIconSvg(params.file) : null;
	if (!svg) error(404, 'No such icon');
	return new Response(svg, {
		headers: {
			'content-type': 'image/svg+xml',
			'cache-control': 'public, max-age=86400',
			// Only ever drawn as a picture; nothing in it may run or load.
			'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
			'x-content-type-options': 'nosniff'
		}
	});
};

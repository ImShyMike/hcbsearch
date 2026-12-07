// Serves HCB and Gravatar images from this site, so the browser can keep them (see #lib/image.ts).
// From HCB only the logos and photos in the database are served, never other files in its
// storage (like receipts). Fetching and the memory cache are in #lib/server/images.ts.
import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { proxied } from '#lib/image.ts';
import { isCached, loadImage } from '#lib/server/images.ts';
import type { RequestHandler } from './$types';

const BROWSER_CACHE = 'public, max-age=604800';

/** Whether an HCB address is an organization's logo or a person's photo. */
async function known(url: string) {
	const [row] = await sql<{ known: boolean }[]>`
		select exists (select 1 from orgs where logo = ${url})
			or exists (select 1 from users where photo = ${url})
			or exists (select 1 from card_grants where recipient_photo = ${url}) as known
	`;
	return row.known;
}

export const GET: RequestHandler = async ({ url }) => {
	const u = url.searchParams.get('u') ?? '';
	let src: URL;
	try {
		src = new URL(u);
	} catch {
		error(400, 'Not an image address');
	}
	if (!proxied(src)) error(400, 'Not an image address');
	if (src.hostname === 'hcb.hackclub.com' && !isCached(src.href) && !(await known(u))) error(404, 'Not found');

	const image = await loadImage(src);
	// Left to the browser to load from the original address.
	if (!image) return new Response(null, { status: 302, headers: { location: src.href } });

	return new Response(image.body, {
		headers: {
			'content-type': image.type,
			'cache-control': BROWSER_CACHE,
			'x-content-type-options': 'nosniff',
			// An SVG opened on its own can't run scripts from this site.
			'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox"
		}
	});
};

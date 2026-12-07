// Serves HCB and Gravatar images from this site, so the browser can keep them (see #lib/image.ts).
// Only the hosts in image.ts are fetched, and from HCB only the logos and photos in the database,
// never other files in its storage (like receipts). Small images are kept in memory up to a size cap.
import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { proxied } from '#lib/image.ts';
import type { RequestHandler } from './$types';

// Where the links redirect to: HCB's storage, and the image CDN Gravatar sends missing photos through.
const HOPS = new Set(['bank-hackclub.s3.amazonaws.com', 'i0.wp.com', 'i1.wp.com', 'i2.wp.com', 'i3.wp.com']);
const MAX_BYTES = 2 * 1024 * 1024;
const CACHE_BYTES = 8 * 1024 * 1024;
// Bigger images are served but not kept, so a few large logos can't push out the avatars.
const KEEP_MAX_BYTES = 256 * 1024;
const BROWSER_CACHE = 'public, max-age=604800';

interface Image {
	type: string;
	body: Uint8Array<ArrayBuffer>;
}

const cache = new Map<string, Image>();
const loading = new Map<string, Promise<Image | null>>();
let cached = 0;

function keep(url: string, image: Image) {
	cache.set(url, image);
	cached += image.body.byteLength;
	for (const [k, v] of cache) {
		if (cached <= CACHE_BYTES) break;
		cache.delete(k);
		cached -= v.body.byteLength;
	}
}

const allowedHop = (url: URL) => proxied(url) || (url.protocol === 'https:' && HOPS.has(url.hostname));

/** Whether an HCB address is an organization's logo or a person's photo. */
async function known(url: string) {
	const [row] = await sql<{ known: boolean }[]>`
		select exists (select 1 from orgs where logo = ${url})
			or exists (select 1 from users where photo = ${url})
			or exists (select 1 from card_grants where recipient_photo = ${url}) as known
	`;
	return row.known;
}

async function fetchImage(src: URL): Promise<Image | null> {
	let url = src;
	for (let hop = 0; hop < 4; hop++) {
		const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
		const next = res.headers.get('location');
		if (res.status >= 300 && res.status < 400 && next) {
			await res.body?.cancel();
			url = new URL(next, url);
			if (!allowedHop(url)) return null;
			continue;
		}
		const type = res.headers.get('content-type') ?? '';
		if (!res.ok || !type.startsWith('image/') || Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) {
			await res.body?.cancel();
			return null;
		}
		const body = new Uint8Array(await res.arrayBuffer());
		return body.byteLength > MAX_BYTES ? null : { type, body };
	}
	return null;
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
	if (src.hostname === 'hcb.hackclub.com' && !cache.has(u) && !(await known(u))) error(404, 'Not found');

	let image = cache.get(u);
	if (image) {
		// Recently used images stay longest.
		cache.delete(u);
		cache.set(u, image);
	} else {
		let pending = loading.get(u);
		if (!pending) {
			pending = fetchImage(src).catch(() => null);
			loading.set(u, pending);
			pending.finally(() => loading.delete(u));
		}
		const got = await pending;
		// Left to the browser to load from the original address.
		if (!got) return new Response(null, { status: 302, headers: { location: src.href } });
		if (!cache.has(u) && got.body.byteLength <= KEEP_MAX_BYTES) keep(u, got);
		image = got;
	}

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

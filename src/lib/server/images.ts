// Fetches the images /img serves (see #lib/image.ts) and keeps the small ones in memory up to a
// size cap. Only the hosts in image.ts are fetched, plus the addresses they redirect to below.
import { proxied } from '#lib/image.ts';

// Where the links redirect to: HCB's storage, and the image CDN Gravatar sends missing photos through.
const HOPS = new Set(['bank-hackclub.s3.amazonaws.com', 'i0.wp.com', 'i1.wp.com', 'i2.wp.com', 'i3.wp.com']);
const MAX_BYTES = 2 * 1024 * 1024;
const CACHE_BYTES = 8 * 1024 * 1024;
// Bigger images are served but not kept, so a few large logos can't push out the avatars.
const KEEP_MAX_BYTES = 256 * 1024;

export interface Image {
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

export const isCached = (url: string) => cache.has(url);

/** The image at this address, from memory when it's there. Null when it can't be fetched. */
export async function loadImage(src: URL): Promise<Image | null> {
	const u = src.href;
	const hit = cache.get(u);
	if (hit) {
		// Recently used images stay longest.
		cache.delete(u);
		cache.set(u, hit);
		return hit;
	}
	let pending = loading.get(u);
	if (!pending) {
		pending = fetchImage(src).catch(() => null);
		loading.set(u, pending);
		pending.finally(() => loading.delete(u));
	}
	const got = await pending;
	if (got && !cache.has(u) && got.body.byteLength <= KEEP_MAX_BYTES) keep(u, got);
	return got;
}

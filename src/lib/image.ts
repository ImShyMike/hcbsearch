// HCB's image links redirect to a signed S3 address that changes every 5 minutes, so browsers
// can't keep them and a reload shows them loading again. Images from these hosts are served
// through /img instead, which the browser may keep for a week.

const HOSTS = new Set(['hcb.hackclub.com', 'gravatar.com', 'secure.gravatar.com', 'www.gravatar.com', 'ui-avatars.com']);

/** Whether /img serves this address: one of the hosts above, over https. */
export function proxied(url: URL) {
	return url.protocol === 'https:' && HOSTS.has(url.hostname) && (url.hostname !== 'hcb.hackclub.com' || url.pathname.startsWith('/storage/'));
}

/** The address to put in an <img>: through /img when that host is served there. */
export function img(src: string): string;
export function img(src: string | null | undefined): string | null;
export function img(src: string | null | undefined) {
	if (!src) return null;
	try {
		return proxied(new URL(src)) ? `/img?u=${encodeURIComponent(src)}` : src;
	} catch {
		return src;
	}
}

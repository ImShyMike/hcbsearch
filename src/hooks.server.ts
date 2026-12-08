// Headers for every response, pages and endpoints alike. The pages' Content-Security-Policy
// comes from the csp option in vite.config.ts. HSTS belongs to the HTTPS proxy in front.
import type { Handle } from '@sveltejs/kit/hooks';

const HEADERS: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	// Older browsers that don't read frame-ancestors.
	'x-frame-options': 'DENY',
	'cross-origin-opener-policy': 'same-origin',
	'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
};

export const handle: Handle = async ({ event, resolve }) => {
	let response = await resolve(event);
	// Some responses (Response.redirect) have headers that can't be changed, so those get copied.
	try {
		response.headers.set('x-content-type-options', HEADERS['x-content-type-options']);
	} catch {
		response = new Response(response.body, response);
	}
	for (const [name, value] of Object.entries(HEADERS)) if (!response.headers.has(name)) response.headers.set(name, value);
	return response;
};

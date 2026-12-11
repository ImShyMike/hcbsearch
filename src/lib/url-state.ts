import { replaceState } from '$app/navigation';
import { page } from '$app/state';

/** A whole number from the address, kept between min and max, or the fallback. */
export function urlInt(name: string, min: number, max: number, fallback: number): number {
	const n = Number(page.url.searchParams.get(name));
	return Number.isInteger(n) && page.url.searchParams.has(name) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Puts page state in the address so a copied link opens the same view, without navigating or adding history.
 * Null and false leave the param out, true writes 1.
 */
export function keepInUrl(params: Record<string, string | number | boolean | null>) {
	const url = new URL(page.url.href);
	for (const [k, v] of Object.entries(params)) {
		if (v === null || v === false) url.searchParams.delete(k);
		else url.searchParams.set(k, v === true ? '1' : String(v));
	}
	if (url.href !== page.url.href) replaceState(url, page.state);
}

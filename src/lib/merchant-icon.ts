// Merchant logos from Hack Club's yellow_pages: the root layout sends which merchants have one.
import { page } from '$app/state';
import { merchantKey } from './merchant-name.ts';

/** The merchant's icon, or null when there isn't one. */
export function merchantIcon(name: string | null | undefined): string | null {
	const icons = page.data.merchantIcons as Record<string, string> | undefined;
	const key = merchantKey(name ?? null);
	const file = key && icons ? icons[key] : undefined;
	return file ? `/merchant-icons/${encodeURIComponent(file)}.svg` : null;
}

// What the search box searches. Transactions is the default and keeps the
// full filter syntax; the others match plain text on names.

export const SEARCH_MODES = {
	transactions: { label: 'Transactions', placeholder: 'Search every public HCB transaction' },
	orgs: { label: 'Organizations', placeholder: 'Search organizations by name or description' },
	users: { label: 'Users', placeholder: 'Search people by name' },
	cards: { label: 'Cards', placeholder: 'Search cards by name or owner' },
	grants: { label: 'Card grants', placeholder: 'Search card grants by recipient, purpose or status' }
} as const;

export type SearchMode = keyof typeof SEARCH_MODES;

export const isSearchMode = (s: string | null): s is SearchMode => s !== null && Object.hasOwn(SEARCH_MODES, s);

/** The home page URL for a mode and query. */
export function modeHref(mode: SearchMode, q: string, page = 1): string {
	const sp = new URLSearchParams();
	if (mode !== 'transactions') sp.set('mode', mode);
	if (q) sp.set('q', q);
	if (page > 1) sp.set('page', String(page));
	const s = sp.toString();
	return s ? `/?${s}` : '/';
}

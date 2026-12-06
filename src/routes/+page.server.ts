import { readParams, search } from '#lib/server/search.ts';
import { searchMode } from '#lib/server/modes.ts';
import { isSearchMode } from '#lib/search/modes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const mode = url.searchParams.get('mode');
	if (isSearchMode(mode) && mode !== 'transactions') {
		const params = readParams(url);
		return { mode, modeResult: await searchMode(mode, params.q, params.page), result: null };
	}
	return { mode: 'transactions' as const, modeResult: null, result: await search(readParams(url)) };
};

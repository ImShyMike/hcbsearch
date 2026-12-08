import { error } from '@sveltejs/kit';
import { atMerchant, merchant } from '#lib/server/merchants.ts';
import { readParams, search } from '#lib/server/search.ts';
import { daily } from '#lib/server/viz.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const name = params.name;
	const exact = url.searchParams.has('exact');
	const [m, result, days] = await Promise.all([
		merchant(name, exact),
		search(readParams(url), [atMerchant(name, exact)]),
		daily(atMerchant(name, exact))
	]);
	if (!m) error(404, 'No card transactions at this merchant');
	return { ...m, result, days };
};

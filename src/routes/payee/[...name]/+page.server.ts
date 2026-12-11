import { error } from '@sveltejs/kit';
import { atPayee, payee } from '#lib/server/payees.ts';
import { readParams, search } from '#lib/server/search.ts';
import { daily } from '#lib/server/viz.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const [p, result, days] = await Promise.all([payee(params.name), search(readParams(url), [atPayee(params.name)]), daily(atPayee(params.name))]);
	if (!p) error(404, 'No payments to this payee');
	return { ...p, result, days };
};

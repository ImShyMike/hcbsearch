import { error } from '@sveltejs/kit';
import { privateOrg, privateScope } from '#lib/server/private.ts';
import { readParams, search } from '#lib/server/search.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const [p, result] = await Promise.all([privateOrg(params.slug), search(readParams(url), [privateScope(params.slug)])]);
	if (!p) error(404, 'Organization not found');
	return { ...p, result };
};

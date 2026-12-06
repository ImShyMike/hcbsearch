import { readParams, search } from '#lib/server/search.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	return { result: await search(readParams(url)) };
};

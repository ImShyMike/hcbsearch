import { merchants } from '#lib/server/merchants.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim();
	const exact = url.searchParams.has('exact');
	return { q, exact, rows: await merchants(q, exact) };
};

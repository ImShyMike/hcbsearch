import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { merchant } from '#lib/server/merchants.ts';
import { readParams, search } from '#lib/server/search.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const name = params.name;
	const [m, result] = await Promise.all([
		merchant(name),
		search(readParams(url), [sql`t.type = 'card_charge' and lower(t.memo) = ${name.toLowerCase()}`])
	]);
	if (!m) error(404, 'No card swipes at this merchant');
	return { ...m, result };
};

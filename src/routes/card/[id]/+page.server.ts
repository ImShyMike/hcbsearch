import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { card } from '#lib/server/subject.ts';
import { cardSpending } from '#lib/server/spending.ts';
import { readParams, search } from '#lib/server/search.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const [subject, spent, result] = await Promise.all([
		card(params.id),
		cardSpending(params.id),
		search(readParams(url), [sql`t.card_id = ${params.id}`])
	]);
	if (!subject) error(404, 'No card with this ID here');
	return { subject, ...spent, result };
};

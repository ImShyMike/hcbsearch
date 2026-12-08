import { error } from '@sveltejs/kit';
import { grant } from '#lib/server/subject.ts';
import { grantSpending } from '#lib/server/spending.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const [subject, spent] = await Promise.all([grant(params.id), grantSpending(params.id)]);
	if (!subject) error(404, 'No card grant with this ID here');
	return { subject, ...spent };
};

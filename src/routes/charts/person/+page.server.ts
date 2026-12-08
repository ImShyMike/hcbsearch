import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Following a person is part of the people chart now.
export const load: PageServerLoad = ({ url }) => {
	const u = url.searchParams.get('u');
	redirect(308, u ? `/charts/people?u=${encodeURIComponent(u)}` : '/charts/people');
};

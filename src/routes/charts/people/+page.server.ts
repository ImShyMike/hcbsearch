import { personMoney } from '#lib/server/charts.ts';
import { findUser } from '#lib/server/users.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const id = url.searchParams.get('u');
	const user = id ? await findUser(id) : null;
	return { user, money: user ? await personMoney(user.id) : null };
};

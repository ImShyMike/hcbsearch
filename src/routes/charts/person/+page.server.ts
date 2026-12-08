import { personMoney } from '#lib/server/charts.ts';
import { searchMode } from '#lib/server/modes.ts';
import { findUser } from '#lib/server/users.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const id = url.searchParams.get('u');
	const [user, found] = await Promise.all([id ? findUser(id) : null, q ? searchMode('users', q, 1, 12) : null]);
	return {
		q,
		user,
		money: user ? await personMoney(user.id) : null,
		people: found?.mode === 'users' ? { rows: found.rows, total: found.total } : null
	};
};

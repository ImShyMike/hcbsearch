import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { activityFor, userCards, userGrants } from '#lib/server/records.ts';
import { readParams, search } from '#lib/server/search.ts';
import { findUser, userOrgs, userTotals } from '#lib/server/users.ts';
import { daily } from '#lib/server/viz.ts';
import type { PageServerLoad } from './$types';

const USER_TABS = ['transactions', 'cards', 'grants', 'activity'] as const;

export const load: PageServerLoad = async ({ params, url }) => {
	const user = await findUser(params.id);
	if (!user) error(404, 'User not found');
	const tab = USER_TABS.find((t) => t === url.searchParams.get('tab')) ?? 'transactions';

	const [orgs, result, cards, grants, activity, stats, days] = await Promise.all([
		userOrgs(user.id),
		tab === 'transactions' ? search(readParams(url), [sql`t.user_id = ${user.id}`]) : null,
		userCards(user.id),
		userGrants(user.id),
		activityFor({ user: user.id }, 30),
		userTotals(user.id),
		tab === 'transactions' ? daily(sql`t.user_id = ${user.id}`) : null
	]);

	return { user, tab, stats, orgs, result, cards, grants, activity, days };
};

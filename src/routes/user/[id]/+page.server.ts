import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { activityPage, cardPage, grantPage } from '#lib/server/records.ts';
import { readParams, search } from '#lib/server/search.ts';
import { findUser, userOrgs, userTotals } from '#lib/server/users.ts';
import { daily } from '#lib/server/viz.ts';
import type { PageServerLoad } from './$types';

const USER_TABS = ['transactions', 'cards', 'grants', 'activity'] as const;

export const load: PageServerLoad = async ({ params, url }) => {
	const user = await findUser(params.id);
	if (!user) error(404, 'User not found');
	const tab = USER_TABS.find((t) => t === url.searchParams.get('tab')) ?? 'transactions';
	// ?page= pages the open tab's list. The others load their first page, for their counts.
	const pageFor = (t: (typeof USER_TABS)[number]) => (t === tab ? Number(url.searchParams.get('page')) || 1 : 1);

	const [orgs, result, cards, grants, activity, stats, days] = await Promise.all([
		userOrgs(user.id),
		tab === 'transactions' ? search(readParams(url), [sql`t.user_id = ${user.id}`]) : null,
		cardPage(sql`r.user_id = ${user.id}`, pageFor('cards')),
		grantPage(sql`g.user_id = ${user.id}`, pageFor('grants')),
		activityPage({ user: user.id }, pageFor('activity')),
		userTotals(user.id),
		tab === 'transactions' ? daily(sql`t.user_id = ${user.id}`) : null
	]);

	return { user, tab, stats, orgs, result, cards, grants, activity, days };
};

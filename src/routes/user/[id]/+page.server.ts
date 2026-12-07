import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { activityFor, userCards, userGrants } from '#lib/server/records.ts';
import { readParams, search } from '#lib/server/search.ts';
import type { PageServerLoad } from './$types';

const USER_TABS = ['transactions', 'cards', 'grants', 'activity'] as const;

export const load: PageServerLoad = async ({ params, url }) => {
	const [user] = await sql<{ id: string; full_name: string | null; photo: string | null; admin: boolean | null; auditor: boolean | null }[]>`
		select id, full_name, photo, admin, auditor from users where id = ${params.id}
	`;
	if (!user) error(404, 'User not found');
	const tab = USER_TABS.find((t) => t === url.searchParams.get('tab')) ?? 'transactions';

	const [orgs, result, cards, grants, activity, [stats]] = await Promise.all([
		sql<{ slug: string; name: string }[]>`
			select o.slug, o.name from org_members m join orgs o on o.id = m.org_id
			where m.user_id = ${user.id} order by o.name
		`,
		tab === 'transactions' ? search(readParams(url), [sql`t.user_id = ${user.id}`]) : null,
		userCards(user.id),
		userGrants(user.id),
		activityFor({ user: user.id }, 30),
		sql<{ txns: number; spent: number }[]>`
			select count(*)::int as txns, coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as spent
			from transactions t where t.user_id = ${user.id} and t.deleted_at is null and not t.ledger_dup
		`
	]);

	return { user, tab, stats, orgs: [...orgs], result, cards, grants, activity };
};

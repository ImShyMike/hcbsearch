import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { activityFor, userCards, userGrants } from '#lib/server/records.ts';
import { readParams, search } from '#lib/server/search.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
	const [user] = await sql<{ id: string; full_name: string | null; photo: string | null }[]>`
		select id, full_name, photo from users where id = ${params.id}
	`;
	if (!user) error(404, 'User not found');

	const [orgs, result, cards, grants, activity] = await Promise.all([
		sql<{ slug: string; name: string }[]>`
			select o.slug, o.name from org_members m join orgs o on o.id = m.org_id
			where m.user_id = ${user.id} order by o.name
		`,
		search(readParams(url), [sql`t.user_id = ${user.id}`]),
		userCards(user.id),
		userGrants(user.id),
		activityFor({ user: user.id }, 30)
	]);

	return { user, orgs: [...orgs], result, cards, grants, activity };
};

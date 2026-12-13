// One person on HCB: who they are, their organizations and how much they spent.
import { sql } from './db.ts';
import { creatorOfO } from './orgs.ts';

export interface UserRow {
	id: string;
	full_name: string | null;
	photo: string | null;
	admin: boolean | null;
	auditor: boolean | null;
}

export async function findUser(id: string): Promise<UserRow | null> {
	const [user] = await sql<UserRow[]>`select id, full_name, photo, admin, auditor from users where id = ${id}`;
	return user ?? null;
}

/** Orgs they're on the team of, and orgs they made. */
export async function userOrgs(userId: string) {
	return [
		...(await sql<{ slug: string; name: string; logo: string | null; stale: boolean; member: boolean; created: boolean }[]>`
			select o.slug, o.name, o.logo, o.stale, m.user_id is not null as member, coalesce(c.user_id = ${userId}, false) as created
			from orgs o
			left join org_members m on m.org_id = o.id and m.user_id = ${userId}
			cross join lateral (select ${creatorOfO()} as user_id) c
			where o.id in (
				select org_id from org_members where user_id = ${userId}
				union
				select a.org_id from activities a join orgs i on i.id = a.org_id
				where a.user_id = ${userId} and a.key = 'organizer_position_invite.create'
					and a.created_at between i.created_at - interval '5 seconds' and i.created_at + interval '10 minutes'
			)
				and (m.user_id is not null or c.user_id = ${userId})
			order by o.name
		`)
	];
}

/** Their transactions, and the money that went out in them. */
export async function userTotals(userId: string) {
	const [stats] = await sql<{ txns: number; spent: number }[]>`
		select count(*)::int as txns, coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as spent
		from transactions t where t.user_id = ${userId} and t.deleted_at is null and not t.ledger_dup and not t.never_settled
	`;
	return stats;
}

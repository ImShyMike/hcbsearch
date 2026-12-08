// One person on HCB: who they are, their organizations and how much they spent.
import { sql } from './db.ts';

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

export async function userOrgs(userId: string) {
	return [
		...(await sql<{ slug: string; name: string }[]>`
			select o.slug, o.name from org_members m join orgs o on o.id = m.org_id
			where m.user_id = ${userId} order by o.name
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

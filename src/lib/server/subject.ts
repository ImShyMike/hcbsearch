// What a `grant:` or `card:` search is about, shown above its transactions.
import { sql } from './db.ts';
import { parseQuery } from '../search/query.ts';
import { NEVER_SETTLED } from './spending.ts';

export interface GrantSubject {
	kind: 'grant';
	id: string;
	purpose: string | null;
	recipient: string | null;
	recipient_photo: string | null;
	status: string | null;
	created_at: Date;
	amount: number;
	balance: number;
	back: number;
	user_id: string | null;
	user_name: string | null;
	user_photo: string | null;
	card_id: string | null;
	org_slug: string;
	org_name: string;
	funding_txn_id: string | null;
	return_txn_id: string | null;
	spending_fetched: boolean;
}

export interface CardSubject {
	kind: 'card';
	id: string;
	name: string | null;
	status: string | null;
	type: string | null;
	issued_at: Date | null;
	user_id: string | null;
	user_name: string | null;
	user_photo: string | null;
	org_slug: string | null;
	org_name: string | null;
	spent: number;
	grant_id: string | null;
}

export type Subject = GrantSubject | CardSubject;

export async function grant(id: string): Promise<GrantSubject | null> {
	const [g] = await sql<Omit<GrantSubject, 'kind'>[]>`
		select g.id, g.purpose, g.recipient, g.recipient_photo, g.status, g.created_at,
			g.amount_cents::float8 as amount, g.balance_cents::float8 as balance,
			coalesce((select -sum(i.amount_cents) from card_grant_items i
				where i.grant_id = g.id and i.kind = 'Card grant' and i.amount_cents < 0), 0)::float8 as back,
			g.user_id, u.full_name as user_name, u.photo as user_photo, g.card_id,
			o.slug as org_slug, o.name as org_name, g.funding_txn_id, g.return_txn_id,
			g.spending_fetched_at is not null as spending_fetched
		from card_grants g join orgs o on o.id = g.org_id left join users u on u.id = g.user_id
		where g.id = ${id}
	`;
	return g ? { kind: 'grant', ...g } : null;
}

export async function card(id: string): Promise<CardSubject | null> {
	const [c] = await sql<Omit<CardSubject, 'kind'>[]>`
		select c.id, c.name, c.status, c.raw ->> 'type' as type, c.happened_at as issued_at,
			c.user_id, coalesce(u.full_name, c.user_name) as user_name, u.photo as user_photo,
			o.slug as org_slug, o.name as org_name,
			coalesce((select -sum(t.amount_cents) from transactions t
				where t.card_id = c.id and t.deleted_at is null and not t.ledger_dup and not ${NEVER_SETTLED}), 0)::float8 as spent,
			coalesce((select g.id from card_grants g where g.card_id = c.id limit 1),
				(select gc.grant_id from grant_cards gc where gc.card_id = c.id limit 1)) as grant_id
		from objects c left join orgs o on o.id = c.org_id left join users u on u.id = c.user_id
		where c.id = ${id} and c.kind = 'card'
	`;
	return c ? { kind: 'card', ...c } : null;
}

/** The grant or card a search is narrowed to, when it has exactly one grant: or card: filter. */
export async function searchSubject(q: string): Promise<Subject | null> {
	const filters = parseQuery(q).filters.filter((f) => !f.neg && (f.key === 'grant' || f.key === 'card'));
	if (filters.length !== 1) return null;
	const [f] = filters;
	return f.key === 'grant' ? grant(f.value) : card(f.value);
}

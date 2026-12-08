// Turns any HCB id (or an HCB URL path) into the page for it here.
import { sql } from './db';

const grantSearch = (id: string) => `/grant/${encodeURIComponent(id)}`;

/** The path here for an HCB id, org slug or grant id; null when we don't know it. */
export async function resolveId(raw: string): Promise<string | null> {
	const id = raw.trim();
	if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
	const prefix = id.includes('_') ? id.slice(0, id.indexOf('_')) : '';

	if (prefix === 'txn') return `/txn/${id}`;
	if (prefix === 'org') return `/org/${id}`;
	if (prefix === 'usr') return `/user/${id}`;

	if (prefix === 'act') {
		const [a] = await sql<{ txn: string | null; slug: string | null; user_id: string | null }[]>`
			select t.id as txn, o.slug, a.user_id from activities a
			left join transactions t on t.id = a.txn_id
			left join orgs o on o.id = a.org_id
			where a.id = ${id}
		`;
		if (!a) return null;
		return a.txn ? `/txn/${a.txn}` : a.slug ? `/org/${a.slug}` : a.user_id ? `/user/${a.user_id}` : null;
	}

	if (prefix === 'crd') {
		const [g] = await sql<{ id: string }[]>`
			select id from card_grants where card_id = ${id}
			union all select grant_id from grant_cards where card_id = ${id} and grant_id is not null
			limit 1
		`;
		if (g) return grantSearch(g.id);
		const [card] = await sql`select 1 from objects where id = ${id} and kind = 'card'`;
		if (card) return `/card/${id}`;
		// Swipes can name a card that was never listed itself.
		const [swiped] = await sql`select 1 from transactions where card_id = ${id} limit 1`;
		return swiped ? `/?q=${encodeURIComponent(`card:${id}`)}` : null;
	}

	if (prefix) {
		// A record (transfer, donation, invoice, card charge...): its transaction, else its org.
		const [t] = await sql<{ id: string }[]>`
			select id from transactions where linked_id = ${id} and deleted_at is null
			union all select o.txn_id from objects o join transactions t on t.id = o.txn_id where o.id = ${id}
			limit 1
		`;
		if (t) return `/txn/${t.id}`;
		const [o] = await sql<{ slug: string }[]>`select g.slug from objects o join orgs g on g.id = o.org_id where o.id = ${id} limit 1`;
		return o ? `/org/${o.slug}` : null;
	}

	// No prefix: an org slug or a card grant id (HCB's grant links have neither).
	const [org] = await sql<{ slug: string }[]>`select slug from orgs where slug = ${id.toLowerCase()}`;
	if (org) return `/org/${org.slug}`;
	const [grant] = await sql<{ id: string }[]>`select id from card_grants where id = ${id}`;
	return grant ? grantSearch(grant.id) : null;
}

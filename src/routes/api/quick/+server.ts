import { json } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { resolveId } from '#lib/server/resolve.ts';
import { money } from '#lib/format.ts';
import type { RequestHandler } from './$types';

export interface QuickItem {
	label: string;
	detail: string;
	href: string;
	/** An org's logo or a person's photo, shown in place of the kind's icon. */
	avatar?: { src: string | null; kind: 'org' | 'user' };
}

export interface QuickGroup {
	title: string;
	items: QuickItem[];
	/** Where "see all" goes. */
	all?: string;
}

const PER = 5;
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
const day = (d: Date | string | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');

/** Grouped matches for the Ctrl+K palette. */
export const GET: RequestHandler = async ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	if (q.length < 2) return json({ groups: [] });
	const p = like(q);
	const lower = q.toLowerCase();
	// The search box's suggestions only want names, not every kind.
	const namesOnly = url.searchParams.get('scope') === 'names';
	// One kind only, for a search box that looks for one kind (a ?mode= page).
	const only = url.searchParams.get('only');
	const want = (kind: string) => (only ? only === kind : !namesOnly || kind === 'orgs' || kind === 'users');

	const [target, orgs, users, cards, grants, txns] = await Promise.all([
		/^[A-Za-z0-9_-]+$/.test(q) && !only ? resolveId(q) : null,
		!want('orgs')
			? []
			: sql<{ slug: string; name: string; logo: string | null; balance: number | null; private: boolean }[]>`
			select * from (
				select slug, name, logo, balance_cents::float8 as balance, false as private from orgs
				where not stale and (name ilike ${p} or slug ilike ${p})
				union all
				select slug, name, null, null, true from private_orgs where name ilike ${p}
			) h
			order by (slug = ${lower} or lower(name) = ${lower}) desc, balance desc nulls last limit ${PER}
		`,
		!want('users')
			? []
			: sql<{ id: string; name: string | null; photo: string | null; orgs: number }[]>`
			select u.id, u.full_name as name, u.photo, (select count(*)::int from org_members m where m.user_id = u.id) as orgs
			from users u where u.full_name ilike ${p}
			order by (lower(u.full_name) = ${lower}) desc, orgs desc limit ${PER}
		`,
		!want('cards')
			? []
			: sql<{ id: string; name: string | null; type: string | null; user_name: string | null; org: string }[]>`
			select c.id, c.name, c.raw ->> 'type' as type, c.user_name, o.name as org
			from objects c join orgs o on o.id = c.org_id
			where c.kind = 'card' and c.deleted_at is null and not o.stale and (c.name ilike ${p} or c.user_name ilike ${p})
			order by c.happened_at desc nulls last limit ${PER}
		`,
		!want('grants')
			? []
			: sql<{ id: string; purpose: string | null; recipient: string | null; status: string | null; amount: number; org: string }[]>`
			select g.id, g.purpose, g.recipient, g.status, g.amount_cents::float8 as amount, o.name as org
			from card_grants g join orgs o on o.id = g.org_id
			where not o.stale and (g.purpose ilike ${p} or g.recipient ilike ${p})
			order by g.created_at desc limit ${PER}
		`,
		// Two letters match most memos, which makes the newest-first sort slow.
		q.length < 3 || !want('transactions') || namesOnly
			? []
			: sql<{ id: string; memo: string | null; amount: number; date: string | null; org: string }[]>`
					select t.id, t.memo, t.amount_cents::float8 as amount, t.date::text, o.name as org
					from transactions t join orgs o on o.id = t.org_id
					where t.memo ilike ${p} and t.deleted_at is null and not t.ledger_dup and not t.never_settled and not o.stale
					order by t.date desc nulls last limit ${PER}
				`
	]);

	const all = (mode: string) => `/?${new URLSearchParams(mode ? { mode, q } : { q })}`;
	const groups: QuickGroup[] = [];
	if (orgs.length)
		groups.push({
			title: 'Organizations',
			all: all('orgs'),
			items: orgs.map((o) => ({
				label: o.name,
				detail: o.private ? 'Transparency mode off' : o.balance !== null ? money(o.balance) : '',
				href: o.private ? `/private/${o.slug}` : `/org/${o.slug}`,
				avatar: { src: o.logo, kind: 'org' as const }
			}))
		});
	if (users.length)
		groups.push({
			title: 'Users',
			all: all('users'),
			items: users.map((u) => ({
				label: u.name ?? u.id,
				detail: `${u.orgs} ${u.orgs === 1 ? 'organization' : 'organizations'}`,
				href: `/user/${u.id}`,
				avatar: { src: u.photo, kind: 'user' as const }
			}))
		});
	if (cards.length)
		groups.push({
			title: 'Cards',
			all: all('cards'),
			items: cards.map((c) => ({
				label: c.name || `${c.user_name?.trim() || 'Unknown'}'s ${c.type ?? ''} card`.replace('  ', ' '),
				detail: c.org,
				href: `/${c.id}`
			}))
		});
	if (grants.length)
		groups.push({
			title: 'Card grants',
			all: all('grants'),
			items: grants.map((g) => ({
				label: g.purpose || 'Card grant',
				detail: [g.recipient && `to ${g.recipient}`, money(g.amount), g.org].filter(Boolean).join(', '),
				href: `/grant/${g.id}`
			}))
		});
	if (txns.length)
		groups.push({
			title: 'Transactions',
			all: all(''),
			items: txns.map((t) => ({ label: t.memo || '(no memo)', detail: `${money(t.amount)}, ${t.org}, ${day(t.date)}`, href: `/txn/${t.id}` }))
		});
	// A slug or id already listed below doesn't need its own row.
	if (target && !groups.some((g) => g.items.some((i) => i.href === target)))
		groups.unshift({ title: 'Go to', items: [{ label: q, detail: 'Open this HCB id', href: target }] });
	return json({ groups });
};

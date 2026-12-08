// Link preview images: /og/site, /og/org/<slug>, /og/user/<id> and /og/merchant/<name>.
// Only names and figures from the database go on a card, never text from the address.
import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { merchantSummary } from '#lib/server/merchants.ts';
import { drawCard, type Card } from '#lib/server/og.ts';
import { categoryLabel, count, money } from '#lib/format.ts';
import type { RequestHandler } from './$types';

const figure = (label: string, value: number | null, format: (n: number) => string) => (value === null ? [] : [{ label, value: format(value) }]);

async function siteCard(): Promise<Card> {
	const [row] = await sql<{ orgs: number; txns: number }[]>`
		select count(*)::int as orgs, coalesce(sum(txn_total), 0)::float8 as txns from orgs where not stale
	`;
	return {
		title: 'Public transactions of organizations on HCB',
		subtitle: 'Not affiliated with HCB',
		figures: [
			{ label: 'Organizations', value: count(row.orgs) },
			{ label: 'Transactions', value: count(row.txns) }
		]
	};
}

async function orgCard(slug: string): Promise<Card | null> {
	const [org] = await sql<
		{ name: string; logo: string | null; category: string | null; country: string | null; balance: number | null; raised: number | null; txns: number | null }[]
	>`
		select name, logo, category, country, balance_cents::float8 as balance, total_raised_cents::float8 as raised, txn_total as txns
		from orgs where slug = ${slug}
	`;
	if (!org) return null;
	return {
		title: org.name,
		subtitle: [org.category && categoryLabel(org.category), org.country].filter(Boolean).join(' · '),
		image: org.logo,
		figures: [...figure('Balance', org.balance, money), ...figure('Raised', org.raised, money), ...figure('Transactions', org.txns, count)]
	};
}

async function userCard(id: string): Promise<Card | null> {
	const [user] = await sql<{ name: string | null; photo: string | null; txns: number; spent: number }[]>`
		select u.full_name as name, u.photo,
			(select count(*)::int from transactions t where t.user_id = u.id and t.deleted_at is null and not t.ledger_dup and not t.never_settled) as txns,
			(select coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 from transactions t
				where t.user_id = u.id and t.deleted_at is null and not t.ledger_dup and not t.never_settled) as spent
		from users u where u.id = ${id}
	`;
	if (!user) return null;
	return {
		title: user.name ?? 'Unnamed user',
		image: user.photo,
		round: true,
		figures: [
			{ label: 'Transactions', value: count(user.txns) },
			{ label: 'Spent', value: money(user.spent) }
		]
	};
}

async function merchantCard(name: string): Promise<Card | null> {
	const s = await merchantSummary(name);
	if (!s) return null;
	return {
		title: s.name,
		subtitle: 'Card transactions',
		figures: [
			{ label: 'Spent', value: money(s.spent) },
			{ label: 'Transactions', value: count(s.swipes) },
			{ label: 'Organizations', value: count(s.orgs) }
		]
	};
}

export const GET: RequestHandler = async ({ params }) => {
	const path = params.path;
	const slash = path.indexOf('/');
	const kind = slash < 0 ? path : path.slice(0, slash);
	const key = slash < 0 ? '' : path.slice(slash + 1);
	if (key.length > 200) error(404, 'Not found');

	const card =
		kind === 'site' && !key
			? siteCard
			: kind === 'org' && key
				? () => orgCard(key)
				: kind === 'user' && key
					? () => userCard(key)
					: kind === 'merchant' && key
						? () => merchantCard(key)
						: null;
	if (!card) error(404, 'Not found');

	const png = await drawCard(`${kind}/${key}`, card);
	if (!png) error(404, 'Not found');
	return new Response(png, {
		headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' }
	});
};

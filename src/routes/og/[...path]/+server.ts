// Link preview images: /og/site, /og/org/<slug>, /og/user/<id>, /og/merchant/<name>, /og/payee/<name>, /og/txn/<id>,
// /og/card/<id>, /og/grant/<id>, /og/people/<user id>[/<org slug>], /og/private/<slug> and /og/page/<name> for the
// site's own pages. Only names and figures from the database go on a card, never text
// from the address.
import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { atMerchant, merchantSummary } from '#lib/server/merchants.ts';
import { atPayee, payeeSummary } from '#lib/server/payees.ts';
import { orgMembers } from '#lib/server/orgs.ts';
import { card as loadCard, grant as loadGrant } from '#lib/server/subject.ts';
import { drawCard, shortCount, shortMoney, type Card, type Face } from '#lib/server/og.ts';
import { siteTotals } from '#lib/server/totals.ts';
import { grantMoney, peopleNetwork, personMoney } from '#lib/server/charts.ts';
import { privateOrg } from '#lib/server/private.ts';
import { siteStats } from '#lib/server/stats.ts';
import { transferEdges } from '#lib/server/transfers.ts';
import { toolCount } from '#lib/server/mcp/index.ts';
import type { RequestHandler } from './$types';

const LEDGER = sql`t.deleted_at is null and not t.ledger_dup and not t.never_settled`;
const orgFace = (o: { name: string; logo: string | null }): Face => ({ src: o.logo, name: o.name });
const person = (name: string | null, photo: string | null): Face => ({ src: photo, name: name ?? '?', round: true });

async function siteCard(): Promise<Card> {
	const totals = await siteTotals();
	return sectionCard('HCB Search', { value: shortCount(totals.txns), label: 'public transactions' });
}

/** A page about the whole site: its name, the site's icon, one number, and the biggest orgs along the bottom. */
async function sectionCard(title: string, figure: Card['figure']): Promise<Card> {
	const [totals, orgs] = await Promise.all([
		siteTotals(),
		sql<{ name: string; logo: string | null }[]>`
			select name, logo from orgs where logo is not null and not stale order by txn_total desc nulls last limit 5
		`
	]);
	return { title, picture: null, figure, faces: orgs.map(orgFace), facesTotal: totals.orgs };
}

// The site's own pages, by the name in /og/page/<name>.
const SECTIONS: Record<string, () => Promise<Card>> = {
	feed: async () => sectionCard('Feed', { value: shortCount((await siteTotals()).txns), label: 'transactions' }),
	merchants: async () => {
		const cards = (await siteStats()).outgoing.find((t) => t.type === 'card_charge');
		return sectionCard('Merchants', cards ? { value: shortMoney(cards.total), label: 'card spending' } : null);
	},
	rankings: async () => sectionCard('Rankings', { value: shortCount((await siteTotals()).orgs), label: 'organizations' }),
	stats: async () => sectionCard('Stats', { value: shortMoney((await siteStats()).totals.balance), label: 'held by orgs' }),
	status: async () => sectionCard('Status', { value: shortCount((await siteTotals()).txns), label: 'transactions' }),
	transfers: async () =>
		sectionCard('Transfers between orgs', { value: shortMoney((await transferEdges()).reduce((n, e) => n + e.amount, 0)), label: 'moved' }),
	people: async () => {
		// Counted like the chart counts them at first: people on 2 to 12 teams.
		const many = (await peopleNetwork()).people.filter((p) => p.length <= 12).length;
		return sectionCard('People across orgs', { value: shortCount(many), label: 'on 2+ teams' });
	},
	grants: async () =>
		sectionCard('Where card grant money ends up', {
			value: shortMoney((await grantMoney()).orgs.reduce((n, o) => n + o.given, 0)),
			label: 'in card grants'
		}),
	mcp: async () => sectionCard('MCP server', { value: String(toolCount), label: 'read-only tools' })
};

const pageCard = (name: string) => (Object.hasOwn(SECTIONS, name) ? SECTIONS[name]() : Promise.resolve(null));

/** One person on the people chart: what they spent or sent, and their teams. */
/** One person's money, or with /<org slug> only what came out of that org. */
async function peopleCard(key: string): Promise<Card | null> {
	const [id, only] = key.split('/', 2);
	const [u] = await sql<{ full_name: string | null; photo: string | null }[]>`select full_name, photo from users where id = ${id}`;
	if (!u) return null;
	const m = await personMoney(id);
	if (only) {
		const mine = m.moves.filter((x) => x.org_slug === only);
		if (!mine.length) return null;
		const logo = await orgLogo(only);
		const name = mine[0].org_name ?? only;
		return {
			title: `${u.full_name ?? 'Someone'}'s money`,
			picture: person(u.full_name, u.photo),
			figure: { value: shortMoney(mine.reduce((n, x) => n + x.amount, 0)), label: 'spent or sent from' },
			faces: logo ? [orgFace({ name, logo })] : [],
			facesLabel: name
		};
	}
	const moved = m.moves.reduce((n, x) => n + x.amount, 0);
	const out = new Map<string, number>();
	for (const x of m.moves) out.set(x.org_id, (out.get(x.org_id) ?? 0) + x.amount);
	const teams = [...m.teams].sort((a, b) => (out.get(b.id) ?? 0) - (out.get(a.id) ?? 0));
	return {
		title: `${u.full_name ?? 'Someone'}'s money`,
		picture: person(u.full_name, u.photo),
		figure: { value: shortMoney(moved), label: 'spent or sent' },
		faces: teams.map(orgFace),
		facesTotal: teams.length
	};
}

/** An org that isn't public, from its transfers with public ones. */
async function privateCard(slug: string): Promise<Card | null> {
	const p = await privateOrg(slug);
	if (!p) return null;
	const slugs = p.partners.map((x) => x.slug);
	const logos = await sql<{ slug: string; name: string; logo: string | null }[]>`select slug, name, logo from orgs where slug = any(${slugs})`;
	const bySlug = new Map(logos.map((o) => [o.slug, o]));
	return {
		title: p.org.name,
		picture: { src: null, name: p.org.name },
		figure: { value: shortMoney(p.org.received), label: 'received' },
		faces: slugs.flatMap((x) => bySlug.get(x) ?? []).map(orgFace),
		facesTotal: slugs.length
	};
}

async function orgCard(slug: string): Promise<Card | null> {
	const [org] = await sql<{ id: string; name: string; logo: string | null; balance: number | null; raised: number | null }[]>`
		select id, name, logo, balance_cents::float8 as balance, total_raised_cents::float8 as raised from orgs where slug = ${slug}
	`;
	if (!org) return null;
	// People with a photo first, so the row shows faces before initials.
	const members = (await orgMembers(org.id)).sort((a, b) => Number(!a.photo) - Number(!b.photo));
	return {
		title: org.name,
		picture: orgFace(org),
		figure:
			org.balance !== null
				? { value: shortMoney(org.balance), label: 'balance' }
				: org.raised !== null
					? { value: shortMoney(org.raised), label: 'raised' }
					: null,
		faces: members.map((m) => person(m.full_name, m.photo)),
		facesTotal: members.length
	};
}

async function userCard(id: string): Promise<Card | null> {
	const [user] = await sql<{ name: string | null; photo: string | null; spent: number }[]>`
		select u.full_name as name, u.photo,
			(select coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 from transactions t
				where t.user_id = u.id and ${LEDGER}) as spent
		from users u where u.id = ${id}
	`;
	if (!user) return null;
	const orgs = await sql<{ name: string; logo: string | null }[]>`
		select o.name, o.logo from org_members m join orgs o on o.id = m.org_id
		where m.user_id = ${id} order by o.logo is null, o.txn_total desc nulls last
	`;
	return {
		title: user.name ?? 'Unnamed user',
		picture: person(user.name, user.photo),
		figure: { value: shortMoney(user.spent), label: 'spent' },
		faces: orgs.map(orgFace),
		facesTotal: orgs.length
	};
}

async function merchantCard(name: string): Promise<Card | null> {
	const s = await merchantSummary(name);
	if (!s) return null;
	const orgs = await sql<{ name: string; logo: string | null }[]>`
		select o.name, o.logo from transactions t join orgs o on o.id = t.org_id
		where t.type = 'card_charge' and ${LEDGER} and ${atMerchant(name)}
		group by o.id, o.name, o.logo
		order by o.logo is null, sum(t.amount_cents) asc
		limit 5
	`;
	return {
		title: s.name,
		picture: { src: null, name: s.name },
		figure: { value: shortMoney(s.spent), label: 'spent here' },
		faces: orgs.map(orgFace),
		facesTotal: s.orgs
	};
}

async function payeeCard(name: string): Promise<Card | null> {
	const s = await payeeSummary(name);
	if (!s) return null;
	const orgs = await sql<{ name: string; logo: string | null }[]>`
		select o.name, o.logo from transactions t join orgs o on o.id = t.org_id
		where ${LEDGER} and t.amount_cents < 0 and ${atPayee(name)}
		group by o.id, o.name, o.logo
		order by o.logo is null, sum(t.amount_cents) asc
		limit 5
	`;
	return {
		title: s.name,
		picture: { src: null, name: s.name },
		figure: { value: shortMoney(s.paid), label: 'paid' },
		faces: orgs.map(orgFace),
		facesTotal: s.orgs
	};
}

async function txnCard(id: string): Promise<Card | null> {
	const [t] = await sql<
		{ memo: string | null; amount: number; org_name: string; org_logo: string | null; user_name: string | null; user_photo: string | null }[]
	>`
		select t.memo, t.amount_cents::float8 as amount,
			o.name as org_name, o.logo as org_logo, coalesce(u.full_name, t.user_name) as user_name, u.photo as user_photo
		from transactions t join orgs o on o.id = t.org_id left join users u on u.id = t.user_id
		where t.id = ${id}
	`;
	if (!t) return null;
	return {
		title: t.memo || 'Transaction',
		picture: { src: t.org_logo, name: t.org_name },
		figure: { value: shortMoney(t.amount), label: t.org_name },
		faces: t.user_name ? [person(t.user_name, t.user_photo)] : [],
		facesLabel: t.user_name
	};
}

async function orgLogo(slug: string | null) {
	if (!slug) return null;
	const [o] = await sql<{ logo: string | null }[]>`select logo from orgs where slug = ${slug}`;
	return o?.logo ?? null;
}

async function cardCard(id: string): Promise<Card | null> {
	const c = await loadCard(id);
	if (!c) return null;
	const orgName = c.org_name ?? 'Card';
	return {
		title: c.name || (c.user_name ? `${c.user_name}'s card` : 'Card'),
		picture: { src: await orgLogo(c.org_slug), name: orgName },
		figure: { value: shortMoney(c.spent), label: 'spent' },
		faces: c.user_name ? [person(c.user_name, c.user_photo)] : [],
		facesLabel: c.user_name
	};
}

async function grantCard(id: string): Promise<Card | null> {
	const g = await loadGrant(id);
	if (!g) return null;
	const who = g.user_name ?? g.recipient;
	return {
		title: g.purpose || 'Card grant',
		picture: { src: await orgLogo(g.org_slug), name: g.org_name },
		figure: { value: shortMoney(g.amount), label: 'granted' },
		faces: who ? [person(who, g.user_photo ?? g.recipient_photo)] : [],
		facesLabel: who
	};
}

const KINDS: Record<string, (key: string) => Promise<Card | null>> = {
	org: orgCard,
	user: userCard,
	merchant: merchantCard,
	payee: payeeCard,
	txn: txnCard,
	card: cardCard,
	grant: grantCard,
	page: pageCard,
	people: peopleCard,
	private: privateCard
};

export const GET: RequestHandler = async ({ params }) => {
	const path = params.path;
	const slash = path.indexOf('/');
	const kind = slash < 0 ? path : path.slice(0, slash);
	const key = slash < 0 ? '' : path.slice(slash + 1);
	if (key.length > 200) error(404, 'Not found');

	const load = kind === 'site' && !key ? siteCard : key && Object.hasOwn(KINDS, kind) ? () => KINDS[kind](key) : null;
	if (!load) error(404, 'Not found');

	const png = await drawCard(`${kind}/${key}`, load);
	if (!png) error(404, 'Not found');
	return new Response(png, {
		headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' }
	});
};

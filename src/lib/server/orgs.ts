// One organization: its row, team, place among other orgs, and money per month.
import { sql } from './db.ts';
import { orgPeriods } from './records.ts';
import { withBalance, type Month } from '../months.ts';

export interface OrgRow {
	id: string;
	slug: string;
	name: string;
	category: string | null;
	website: string | null;
	logo: string | null;
	frozen: boolean | null;
	demo_mode: boolean | null;
	stale: boolean;
	listed: boolean;
	balance_cents: number | null;
	total_raised_cents: number | null;
	incoming_balance_cents: number | null;
	/** HCB's fee the org owes but hasn't paid yet. */
	fee_balance_cents: number | null;
	txn_total: number | null;
	txn_crawled_at: Date | null;
	objects_crawled_at: Date | null;
	/** When HCB last gave us the balance: hourly from the org list, or with the org's newest activity. */
	balance_checked_at: Date;
	created_at: Date | null;
	description: string | null;
	/** What the organization wrote about itself on HCB, in Markdown, when it says more than the description. */
	message: string | null;
	country: string | null;
}

/** An org by its slug or `org_` ID. */
export async function findOrg(slugOrId: string): Promise<OrgRow | null> {
	const [org] = await sql<OrgRow[]>`
		select id, slug, name, category, website, logo, frozen, demo_mode, stale, listed, description, country,
			balance_cents::float8 as balance_cents, total_raised_cents::float8 as total_raised_cents,
			incoming_balance_cents::float8 as incoming_balance_cents, fee_balance_cents::float8 as fee_balance_cents,
			txn_total, txn_crawled_at, objects_crawled_at, greatest(last_seen_at, last_activity_at) as balance_checked_at, created_at,
			nullif(nullif(btrim(raw->>'public_message'), ''), coalesce(btrim(description), '')) as message
		from orgs where slug = ${slugOrId} or id = ${slugOrId}
	`;
	return org ?? null;
}

export interface MemberRow {
	id: string;
	full_name: string | null;
	photo: string | null;
	admin: boolean | null;
	auditor: boolean | null;
}

export async function orgMembers(orgId: string) {
	return [
		...(await sql<MemberRow[]>`
			select u.id, u.full_name, u.photo, u.admin, u.auditor from org_members m join users u on u.id = m.user_id
			where m.org_id = ${orgId} order by u.full_name
		`)
	];
}

/**
 * The user_id of whoever made the org `o`, or null. HCB's "organization created" activity has no user, but making an org sends its
 * first team invites in the same moment, and an invite names who sent it. Invites sent much later say
 * nothing about who made it, so only one within ten minutes of the org's creation counts. Orgs from
 * HCB's old apply site are the reason it isn't a few seconds: their first invite came from the API
 * with no user on it, so the first one we see is the applicant inviting their team a minute later.
 * The org page, user pages and the creator: filter all use this.
 */
export const creatorOfO = () => sql`(
	select a.user_id from activities a
	where a.org_id = o.id and a.key = 'organizer_position_invite.create' and a.user_id is not null
		and a.created_at between o.created_at - interval '5 seconds' and o.created_at + interval '10 minutes'
	order by abs(extract(epoch from a.created_at - o.created_at)), a.created_at
	limit 1
)`;

export async function orgCreator(orgId: string) {
	const [creator] = await sql<{ id: string; full_name: string | null }[]>`
		select u.id, u.full_name from orgs o join users u on u.id = ${creatorOfO()} where o.id = ${orgId}
	`;
	return creator ?? null;
}

export interface CreatorHit {
	id: string;
	full_name: string;
	photo: string | null;
	/** Orgs they made that the org search shows. */
	orgs: number;
	/** Others who made orgs under the same name. */
	namesakes: number;
}

/** People whose name has `text` in it and who made orgs, for the creator: filter's suggestions. */
export async function findCreators(text: string, limit = 8) {
	const name = `%${text.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
	return [
		...(await sql<CreatorHit[]>`
			with made as (
				select u.id, u.full_name, u.photo, count(*)::int as orgs from (
					select distinct a.org_id from activities a join users u on u.id = a.user_id
					where a.key = 'organizer_position_invite.create' and u.full_name ilike ${name}
					offset 0
				) c
				join orgs o on o.id = c.org_id and not o.stale and not coalesce(o.demo_mode, false)
				join users u on u.id = ${creatorOfO()}
				where u.full_name ilike ${name}
				group by u.id
			)
			select id, full_name, photo, orgs, (count(*) over (partition by lower(full_name)) - 1)::int as namesakes
			from made order by orgs desc, full_name limit ${limit}
		`)
	];
}

export type ParentHit = { slug: string; name: string; logo: string | null; children: number };

/** Orgs with sub-organizations, by name or slug, for the parent: filter. */
export async function findParents(text: string, limit = 8) {
	const like = `%${text.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
	return [
		...(await sql<ParentHit[]>`
			select o.slug, o.name, o.logo, count(*)::int as children
			from org_parents p join orgs o on o.id = p.parent_id join orgs c on c.id = p.id and not c.stale
			where o.name ilike ${like} or o.slug ilike ${like}
			group by o.id order by children desc, o.name limit ${limit}
		`)
	];
}

export type SubOrg = {
	slug: string;
	name: string;
	logo: string | null;
	tags: string[];
	team: number;
	balance_cents: number | null;
	total_raised_cents: number | null;
	/** Its own sub-orgs, and their money, all the way down. */
	subs: number;
	sub_balance_cents: number;
};

/**
 * The orgs this one is part of (the top one first), its own sub-organizations, and what its whole tree of
 * sub-orgs holds. HCB lets sub-orgs have sub-orgs, so both walk more than one step. The depth cap only
 * keeps a loop in the links from going forever.
 */
export async function orgFamily(orgId: string) {
	const [ancestors, children, [tree]] = await Promise.all([
		sql<{ slug: string; name: string }[]>`
			with recursive up as (
				select p.parent_id as id, 1 as depth from org_parents p where p.id = ${orgId}
				union all
				select p.parent_id, up.depth + 1 from up join org_parents p on p.id = up.id where up.depth < 10
			)
			select o.slug, o.name from up join orgs o on o.id = up.id order by up.depth desc
		`,
		// Tags are the parent's own labels for its sub-organizations.
		sql<SubOrg[]>`
			with recursive down as (
				select p.id, p.id as top, 1 as depth from org_parents p where p.parent_id = ${orgId}
				union all
				select p.id, down.top, down.depth + 1 from down join org_parents p on p.parent_id = down.id where down.depth < 10
			),
			below as (
				select d.top, count(*)::int as subs, coalesce(sum(o.balance_cents), 0) as sub_balance_cents
				from down d join orgs o on o.id = d.id and not o.stale
				where d.depth > 1 group by d.top
			)
			select o.slug, o.name, o.logo, p.tags, o.balance_cents::float8 as balance_cents, o.total_raised_cents::float8 as total_raised_cents,
				(select count(*)::int from org_members m where m.org_id = o.id) as team,
				coalesce(b.subs, 0) as subs, coalesce(b.sub_balance_cents, 0)::float8 as sub_balance_cents
			from org_parents p join orgs o on o.id = p.id left join below b on b.top = o.id
			where p.parent_id = ${orgId} and not o.stale order by o.name
		`,
		sql<{ orgs: number; balance_cents: number; raised_cents: number }[]>`
			with recursive down as (
				select p.id, 1 as depth from org_parents p where p.parent_id = ${orgId}
				union all
				select p.id, down.depth + 1 from down join org_parents p on p.parent_id = down.id where down.depth < 10
			)
			select count(*)::int as orgs, coalesce(sum(o.balance_cents), 0)::float8 as balance_cents,
				coalesce(sum(o.total_raised_cents), 0)::float8 as raised_cents
			from (select distinct id from down) d join orgs o on o.id = d.id and not o.stale
		`
	]);
	return { parent: ancestors.at(-1) ?? null, ancestors: [...ancestors], children: [...children], tree };
}

/** Transactions on the org's ledger, not counting removed ones. */
export async function orgTxnCount(orgId: string) {
	const [{ txns }] = await sql<{ txns: number }[]>`
		select count(*)::int as txns from transactions t where t.org_id = ${orgId} and t.deleted_at is null and not t.ledger_dup and not t.never_settled
	`;
	return txns;
}

/** Donors giving monthly. HCB's recurring donations come once a month, so the last 30 days hold about one per donor. */
export async function orgMonthlyDonors(orgId: string) {
	const [{ monthly }] = await sql<{ monthly: number }[]>`
		select count(*)::int as monthly from objects
		where org_id = ${orgId} and kind = 'donation' and (raw->>'recurring')::boolean and status <> 'refunded'
			and deleted_at is null and happened_at > now() - interval '30 days'
	`;
	return monthly;
}

// The balance line is worked back from today's balance, so it's only drawn when the ledger adds up to it.
// Otherwise money the ledger doesn't show would shift the whole line. A gap too small to see next to
// the line's highest point (money still on its way in, say) is fine.
function balanceFits(months: Month[], balance: number | null) {
	if (balance === null) return false;
	const ledger = months.reduce((n, m) => n + m.inflow - m.outflow, 0);
	const peak = Math.max(...withBalance(months, balance).map((m) => Math.abs(m.balance!)), 0);
	return Math.abs(balance - ledger) <= Math.max(10_000, peak * 0.01);
}

/** Money in and out per month (or week), with the balance at the end of each when the ledger adds up to today's. */
export async function orgCashflow(org: Pick<OrgRow, 'id' | 'balance_cents'>) {
	const [{ unit, months }, [{ pending }]] = await Promise.all([
		orgPeriods(org.id),
		// HCB's balance leaves out card transactions that haven't settled, but the bars count them,
		// so the line ends at the balance they'll leave.
		sql<{ pending: number }[]>`
			select coalesce(sum(t.amount_cents), 0)::float8 as pending from transactions t
			where t.org_id = ${org.id} and t.pending and t.type in ('card_charge', 'card_force_capture')
				and t.source = 'ledger' and t.deleted_at is null
		`
	]);
	const balance = org.balance_cents === null ? null : org.balance_cents + pending;
	return { unit, months: balanceFits(months, balance) ? withBalance(months, balance!) : months };
}

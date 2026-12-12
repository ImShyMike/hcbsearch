// Data for the big site-wide charts under /charts. Each one scans a whole table, and none of them
// needs to be up to the second, so each is kept for ten minutes.
import { sql } from './db.ts';
import { kept } from './kept.ts';

const LIVE = sql`not o.stale and not coalesce(o.demo_mode, false)`;

export interface TeamOrg {
	slug: string;
	name: string;
	/** People on its team. */
	team: number;
}

/**
 * People on more than one organization's team: for each, the indexes in `orgs` of their teams.
 * The page links organizations that share people, and leaves out people on too many teams.
 */
export const peopleNetwork = kept(10 * 60_000, async () => {
	const rows = await sql<{ id: string; name: string | null; teams: string[] }[]>`
		with m as (
			select m.user_id, m.org_id from org_members m join orgs o on o.id = m.org_id where ${LIVE}
		)
		select m.user_id as id, u.full_name as name, array_agg(m.org_id order by m.org_id) as teams
		from m left join users u on u.id = m.user_id group by m.user_id, u.full_name having count(*) > 1
	`;
	const ids = [...new Set(rows.flatMap((r) => r.teams))];
	const orgs = await sql<(TeamOrg & { id: string })[]>`
		select o.id, o.slug, o.name, (select count(*)::int from org_members m where m.org_id = o.id) as team
		from orgs o where o.id = any(${ids})
	`;
	const at = new Map(orgs.map((o, i) => [o.id, i]));
	return {
		orgs: orgs.map(({ slug, name, team }) => ({ slug, name, team })),
		people: rows.map((r) => r.teams.map((id) => at.get(id)!)),
		/** Who each entry of `people` is. */
		who: rows.map((r) => ({ id: r.id, name: r.name ?? 'No name' }))
	};
});

export interface GrantOrg {
	slug: string | null;
	name: string;
	grants: number;
	given: number;
	back: number;
	left: number;
	spent: number;
	/** Spent at each merchant in `merchants`, by index; the last is everywhere else. */
	at: number[];
}

/**
 * Card grant money from the biggest granting orgs, what happened to it (spent, came back, still on the
 * cards), and where the spent part went. Merchants come from the grants' itemized spending, scaled to
 * each org's spending so the flows add up (itemized rows and balances disagree by about a percent).
 */
export const grantMoney = kept(10 * 60_000, async (topOrgs: number = 30, topMerchants: number = 30) => {
	const [orgs, merchants, pairs] = await Promise.all([
		sql<{ id: string; slug: string | null; name: string | null; grants: number; given: number; back: number; left: number }[]>`
			with back as (
				select grant_id, -sum(amount_cents) as cents from card_grant_items
				where kind = 'Card grant' and amount_cents < 0 group by 1
			)
			select g.org_id as id, o.slug, o.name, count(*)::int as grants, sum(g.amount_cents)::float8 as given,
				coalesce(sum(b.cents), 0)::float8 as back, coalesce(sum(g.balance_cents), 0)::float8 as left
			from card_grants g left join back b on b.grant_id = g.id left join orgs o on o.id = g.org_id
			group by 1, 2, 3 order by given desc
		`,
		sql<{ key: string; name: string; spent: number; swipes: number }[]>`
			select lower(i.memo) as key, mode() within group (order by i.memo) as name,
				(-sum(i.amount_cents))::float8 as spent, count(*)::int as swipes
			from card_grant_items i
			where i.kind = 'Card charge' and i.amount_cents <> 0 and i.memo is not null
			group by 1 having sum(i.amount_cents) < 0 order by spent desc limit ${topMerchants}
		`,
		sql<{ org: string; key: string; spent: number }[]>`
			select g.org_id as org, lower(i.memo) as key, (-sum(i.amount_cents))::float8 as spent
			from card_grant_items i join card_grants g on g.id = i.grant_id
			where i.kind = 'Card charge' and i.amount_cents <> 0
			group by 1, 2
		`
	]);
	const mIndex = new Map(merchants.map((m, i) => [m.key, i]));
	const itemized = new Map<string, number[]>();
	for (const p of pairs) {
		const row = itemized.get(p.org) ?? Array(merchants.length + 1).fill(0);
		row[mIndex.get(p.key) ?? merchants.length] += p.spent;
		itemized.set(p.org, row);
	}
	const shaped = (o: (typeof orgs)[number]): GrantOrg & { id: string } => {
		const spent = Math.max(0, o.given - o.back - o.left);
		const row = (itemized.get(o.id) ?? Array(merchants.length + 1).fill(0)).map((v) => Math.max(0, v));
		const sum = row.reduce((a, b) => a + b, 0);
		// No itemized rows at all: the spending can't be placed, so it counts as everywhere else.
		const at = sum > 0 ? row.map((v) => (v * spent) / sum) : [...row.slice(0, -1), spent];
		return { id: o.id, slug: o.slug, name: o.name ?? 'An organization no longer public', grants: o.grants, given: o.given, back: o.back, left: o.left, spent, at };
	};
	const all = orgs.map(shaped);
	const top = all.slice(0, topOrgs);
	const tail = all.slice(topOrgs);
	const rest: GrantOrg = {
		slug: null,
		name: 'All other orgs',
		grants: tail.reduce((n, o) => n + o.grants, 0),
		given: tail.reduce((n, o) => n + o.given, 0),
		back: tail.reduce((n, o) => n + o.back, 0),
		left: tail.reduce((n, o) => n + o.left, 0),
		spent: tail.reduce((n, o) => n + o.spent, 0),
		at: tail.reduce((acc, o) => acc.map((v, i) => v + o.at[i]), Array(merchants.length + 1).fill(0))
	};
	return {
		orgs: [...top.map(({ id: _, ...o }) => o), ...(tail.length ? [rest] : [])],
		merchants: merchants.map(({ name, spent, swipes }) => ({ name, spent, swipes }))
	};
}, (topOrgs = 30, topMerchants = 30) => `${topOrgs},${topMerchants}`);

export type MoveKind = 'card' | 'grantcard' | 'reimbursed' | 'payment' | 'transfer' | 'grant';

export interface PersonMove {
	org_id: string;
	org_slug: string | null;
	org_name: string | null;
	kind: MoveKind;
	/** Who or what the money went to. */
	target: string;
	/** That org's or person's page here, when there is one. */
	href: string | null;
	n: number;
	amount: number;
}

/**
 * Money one person moved, by org, kind and where it went: their card swipes (merchants), reimbursements
 * paid to them, payments they sent (payees), transfers they made, and card grants they gave or topped up (recipients).
 * Refunds and other money in aren't counted; the flags show them.
 */
export async function personMoney(userId: string) {
	const [moves, flags, grantsIn, teams] = await Promise.all([
		sql<PersonMove[]>`
			with mine as (
				select t.org_id, t.amount_cents, t.type,
					case
						when t.type = 'card_charge' and t.card_grant_id is not null then 'grantcard'
						when t.type = 'card_charge' then 'card'
						when t.type = 'reimbursed_expense' then 'reimbursed'
						when t.type in ('ach_transfer', 'wire_transfer', 'check', 'wise_transfer', 'paypal_transfer') then 'payment'
						when t.type = 'card_grant' or topup.recipient is not null then 'grant'
						when t.type = 'transfer' then 'transfer'
					end as kind,
					case
						when t.type = 'card_charge' then coalesce(t.merchant, 'Unknown merchant')
						when t.type = 'reimbursed_expense' then 'Paid back to them'
						when t.type = 'card_grant' then coalesce(g.recipient, 'Unknown recipient')
						when topup.recipient is not null then topup.recipient
						when t.type = 'transfer' then coalesce(c.name, t.other_name, t.beneficiary, 'Unknown')
						else coalesce(t.beneficiary, 'Unknown payee')
					end as target,
					case
						-- A grant whose person isn't known links to the grant itself.
						when t.type = 'card_grant' then coalesce('/user/' || g.user_id, '/grant/' || g.id)
						when topup.recipient is not null then coalesce('/user/' || topup.user_id, '/grant/' || topup.grant_id)
						when t.type = 'transfer' then coalesce('/org/' || c.slug, '/private/' || p.slug)
					end as href
				from transactions t
				left join orgs c on c.id = t.counterparty_org_id
				left join private_orgs p on p.slug = t.other_slug and (t.transfer_lookup is null or t.transfer_lookup = 'private')
				left join card_grants g on g.funding_txn_id = t.id
				-- HCB files grant top-ups as plain transfers, so they count as card grant money here.
				left join lateral (
					select coalesce(item.recipient, case when t.memo ilike 'Topup of grant to %' then substr(t.memo, 19) end) as recipient, item.user_id, item.grant_id
					from (select 1) one
					left join lateral (
						select tg.recipient, tg.user_id, tg.id as grant_id from card_grant_items i join card_grants tg on tg.id = i.grant_id where i.txn_id = t.id limit 1
					) item on true
					where t.type = 'transfer' and t.counterparty_org_id is null
				) topup on true
				where t.user_id = ${userId} and t.amount_cents < 0
					and t.deleted_at is null and not t.ledger_dup and not t.never_settled
			)
			select m.org_id, o.slug as org_slug, o.name as org_name, m.kind, m.target,
				coalesce(m.who, case when count(distinct m.href) = 1 then min(m.href) end) as href,
				count(*)::int as n, (-sum(m.amount_cents))::float8 as amount
			from (
				-- Two people or orgs can share a name, so a page of their own keeps them apart.
				select *, case when href like '/user/%' or href like '/org/%' or href like '/private/%' then href end as who from mine
			) m left join orgs o on o.id = m.org_id
			where m.kind is not null
			group by 1, 2, 3, 4, 5, m.who
		`,
		sql<
			{
				missing: number;
				missing_amount: number;
				declined: number;
				declined_amount: number;
				refunds: number;
				refund_amount: number;
				self_grants: number;
				self_grant_amount: number;
				self_pay: number;
				self_pay_amount: number;
			}[]
		>`
			with u as (select full_name from users where id = ${userId})
			select
				count(*) filter (where t.receipts_missing and not t.never_settled)::int as missing,
				coalesce(-sum(t.amount_cents) filter (where t.receipts_missing and not t.never_settled), 0)::float8 as missing_amount,
				count(*) filter (where t.never_settled)::int as declined,
				coalesce(-sum(t.amount_cents) filter (where t.never_settled), 0)::float8 as declined_amount,
				count(*) filter (where t.type = 'card_charge' and t.amount_cents > 0 and not t.never_settled)::int as refunds,
				coalesce(sum(t.amount_cents) filter (where t.type = 'card_charge' and t.amount_cents > 0 and not t.never_settled), 0)::float8 as refund_amount,
				(select count(*)::int from card_grants g join transactions f on f.id = g.funding_txn_id
					where f.user_id = ${userId} and g.user_id = ${userId}) as self_grants,
				(select coalesce(sum(g.amount_cents), 0)::float8 from card_grants g join transactions f on f.id = g.funding_txn_id
					where f.user_id = ${userId} and g.user_id = ${userId}) as self_grant_amount,
				count(*) filter (where t.amount_cents < 0 and t.beneficiary is not null and length((select full_name from u)) > 3
					and lower(t.beneficiary) = lower((select full_name from u)))::int as self_pay,
				coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0 and t.beneficiary is not null and length((select full_name from u)) > 3
					and lower(t.beneficiary) = lower((select full_name from u))), 0)::float8 as self_pay_amount
			from transactions t
			where t.user_id = ${userId} and t.deleted_at is null and not t.ledger_dup
		`,
		sql<{ n: number; given: number }[]>`
			select count(*)::int as n, coalesce(sum(amount_cents), 0)::float8 as given from card_grants where user_id = ${userId}
		`,
		sql<{ id: string; slug: string; name: string; logo: string | null }[]>`
			select o.id, o.slug, o.name, o.logo from org_members m join orgs o on o.id = m.org_id
			where m.user_id = ${userId} and not o.stale order by o.name
		`
	]);
	for (const m of moves) {
		if (m.kind === 'payment' && m.target !== 'Unknown payee') m.href = `/payee/${encodeURIComponent(m.target)}`;
		// Grants to one name with no single page (several grants, nobody matched): a search for them.
		else if (m.kind === 'grant' && !m.href) m.href = `/?q=${encodeURIComponent(`user:${userId} type:card_grant ${m.target}`)}`;
		else if (m.kind === 'reimbursed') m.href = `/?q=${encodeURIComponent(`user:${userId} type:reimbursed_expense`)}`;
	}
	return { moves: [...moves], flags: flags[0], grantsIn: grantsIn[0], teams: [...teams] };
}

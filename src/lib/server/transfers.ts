// Money moved between organizations by HCB transfers.
import { sql } from './db.ts';
import { kept } from './kept.ts';
import type { GraphEdge } from '../graph.ts';

/**
 * Every pair of orgs that sent each other money, one edge per direction.
 * With one org, only the edges touching it; with more, only the edges between them.
 */
export const transferEdges = kept(5 * 60_000, edges, (orgs: string[] = []) => orgs.join(','));

async function edges(orgs: string[] = []) {
	const among =
		orgs.length === 0
			? sql``
			: orgs.length === 1
				? sql`and (org_id = ${orgs[0]} or counterparty_org_id = ${orgs[0]})`
				: sql`and org_id = any(${orgs}) and counterparty_org_id = any(${orgs})`;
	// Each transfer can show up on both orgs' ledgers, so every direction takes
	// the larger of the sender's and the receiver's totals instead of adding them.
	return [
		...(await sql<GraphEdge[]>`
			with sides as (
				select
					case when amount_cents < 0 then org_id else counterparty_org_id end as source,
					case when amount_cents < 0 then counterparty_org_id else org_id end as target,
					amount_cents < 0 as sender_side,
					abs(amount_cents) as amount
				from transactions
				where source = 'ledger' and deleted_at is null and type = 'transfer' and amount_cents <> 0
					and counterparty_org_id is not null and counterparty_org_id <> org_id ${among}
			)
			select source, target,
				greatest(
					coalesce(sum(amount) filter (where sender_side), 0),
					coalesce(sum(amount) filter (where not sender_side), 0)
				)::float8 as amount,
				greatest(count(*) filter (where sender_side), count(*) filter (where not sender_side))::int as count
			from sides
			group by source, target
		`)
	];
}

/** One person on the transfer chart: the transfers they made between orgs, and their orgs. */
export async function personTransfers(userId: string) {
	const [edges, orgs] = await Promise.all([
		sql<GraphEdge[]>`
			with sides as (
				select
					case when amount_cents < 0 then org_id else counterparty_org_id end as source,
					case when amount_cents < 0 then counterparty_org_id else org_id end as target,
					amount_cents < 0 as sender_side,
					abs(amount_cents) as amount
				from transactions
				where user_id = ${userId} and source = 'ledger' and deleted_at is null and type = 'transfer' and amount_cents <> 0
					and counterparty_org_id is not null and counterparty_org_id <> org_id
			)
			select source, target,
				greatest(coalesce(sum(amount) filter (where sender_side), 0), coalesce(sum(amount) filter (where not sender_side), 0))::float8 as amount,
				greatest(count(*) filter (where sender_side), count(*) filter (where not sender_side))::int as count
			from sides
			group by source, target
			order by amount desc
		`,
		// Their teams, and the orgs they moved money out of.
		sql<{ id: string; slug: string; name: string; logo: string | null; team: boolean; out: number }[]>`
			select o.id, o.slug, o.name, o.logo, bool_or(x.team) as team, sum(x.out)::float8 as out
			from (
				select org_id, true as team, 0::bigint as out from org_members where user_id = ${userId}
				union all
				select org_id, false, -amount_cents from transactions
				where user_id = ${userId} and amount_cents < 0 and deleted_at is null and not ledger_dup and not never_settled
			) x
			join orgs o on o.id = x.org_id
			where not o.stale
			group by o.id
			order by out desc, o.name
		`
	]);
	return { edges: [...edges], orgs: [...orgs] };
}

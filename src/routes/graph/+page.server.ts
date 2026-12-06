import { sql } from '#lib/server/db.ts';
import type { GraphEdge, GraphNode } from '#lib/graph.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	// Each transfer can show up on both orgs' ledgers, so every direction takes
	// the larger of the sender's and the receiver's totals instead of adding them.
	const edges = await sql<GraphEdge[]>`
		with sides as (
			select
				case when amount_cents < 0 then org_id else counterparty_org_id end as source,
				case when amount_cents < 0 then counterparty_org_id else org_id end as target,
				amount_cents < 0 as sender_side,
				abs(amount_cents) as amount
			from transactions
			where source = 'ledger' and deleted_at is null and type = 'transfer' and amount_cents <> 0
				and counterparty_org_id is not null and counterparty_org_id <> org_id
		)
		select source, target,
			greatest(
				coalesce(sum(amount) filter (where sender_side), 0),
				coalesce(sum(amount) filter (where not sender_side), 0)
			)::float8 as amount,
			greatest(count(*) filter (where sender_side), count(*) filter (where not sender_side))::int as count
		from sides
		group by source, target
	`;
	const ids = [...new Set(edges.flatMap((e) => [e.source, e.target]))];
	const nodes = await sql<GraphNode[]>`select id, slug, name from orgs where id = any(${ids})`;
	return { nodes: [...nodes], edges: [...edges] };
};

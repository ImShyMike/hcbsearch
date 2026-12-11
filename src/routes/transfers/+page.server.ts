import { sql } from '#lib/server/db.ts';
import { transferEdges } from '#lib/server/transfers.ts';
import type { GraphNode } from '#lib/graph.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const u = url.searchParams.get('u');
	const [edges, who] = await Promise.all([
		transferEdges(),
		u ? sql<{ id: string; full_name: string | null }[]>`select id, full_name from users where id = ${u}` : []
	]);
	const ids = [...new Set(edges.flatMap((e) => [e.source, e.target]))];
	const nodes = await sql<GraphNode[]>`select id, slug, name from orgs where id = any(${ids})`;
	return { nodes: [...nodes], edges, who: who[0] ?? null };
};

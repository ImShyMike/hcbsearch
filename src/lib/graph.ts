// Shapes the org transfer graph for drawing.

export interface GraphNode {
	id: string;
	slug: string;
	name: string;
}

/** Money sent from `source` to `target`, in cents, over `count` transfers. */
export interface GraphEdge {
	source: string;
	target: string;
	amount: number;
	count: number;
}

export interface Partner {
	id: string;
	sent: number;
	received: number;
}

export interface OrgFlow {
	sent: number;
	received: number;
	partners: Partner[];
}

/** Totals and partners per org, partners sorted by money moved either way. */
export function flows(edges: GraphEdge[]): Map<string, OrgFlow> {
	const out = new Map<string, { sent: number; received: number; partners: Map<string, Partner> }>();
	const get = (id: string) => {
		let f = out.get(id);
		if (!f) out.set(id, (f = { sent: 0, received: 0, partners: new Map() }));
		return f;
	};
	const partner = (f: ReturnType<typeof get>, id: string) => {
		let p = f.partners.get(id);
		if (!p) f.partners.set(id, (p = { id, sent: 0, received: 0 }));
		return p;
	};
	for (const e of edges) {
		const s = get(e.source);
		const t = get(e.target);
		s.sent += e.amount;
		t.received += e.amount;
		partner(s, e.target).sent += e.amount;
		partner(t, e.source).received += e.amount;
	}
	const result = new Map<string, OrgFlow>();
	for (const [id, f] of out) {
		const partners = [...f.partners.values()].sort((a, b) => b.sent + b.received - (a.sent + a.received));
		result.set(id, { sent: f.sent, received: f.received, partners });
	}
	return result;
}

/** Dot radius: area grows with money moved, so HQ doesn't swallow the screen. */
export function radius(total: number, maxTotal: number) {
	return 2 + 22 * Math.sqrt(maxTotal > 0 ? total / maxTotal : 0);
}

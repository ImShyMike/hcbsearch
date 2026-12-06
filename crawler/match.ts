// Pairs rows from HTML pages (which have no ids) with transactions we already have.

export interface MatchItem {
	at: number;
	amount: number;
	/** A name or memo to look for in the candidate's text. */
	name: string | null;
}

export interface MatchCandidate {
	id: string;
	at: number;
	amount: number;
	text: string;
}

export interface MatchOptions {
	/** How far before the item a candidate may be, in ms. */
	before: number;
	/** How far after. */
	after: number;
	/** Only accept candidates whose text contains the item's name. */
	requireName?: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Whether `text` mentions `name`, ignoring case, spacing and punctuation. */
export function mentions(text: string, name: string | null): boolean {
	const n = name ? norm(name) : '';
	return n.length > 0 && norm(text).includes(n);
}

/**
 * Pairs each item with an unused candidate of the same amount inside the time
 * window, one to one. Candidates that mention the item's name win, then the
 * closest in time. Returns candidate ids by item index.
 */
export function pairByTime(items: MatchItem[], candidates: MatchCandidate[], opts: MatchOptions): Map<number, string> {
	const byAmount = new Map<number, MatchCandidate[]>();
	for (const c of candidates) {
		const list = byAmount.get(c.amount);
		if (list) list.push(c);
		else byAmount.set(c.amount, [c]);
	}
	const options: { item: number; id: string; named: boolean; gap: number }[] = [];
	items.forEach((it, i) => {
		for (const c of byAmount.get(it.amount) ?? []) {
			if (c.at < it.at - opts.before || c.at > it.at + opts.after) continue;
			const named = mentions(c.text, it.name);
			if (opts.requireName && !named) continue;
			options.push({ item: i, id: c.id, named, gap: Math.abs(c.at - it.at) });
		}
	});
	options.sort((a, b) => Number(b.named) - Number(a.named) || a.gap - b.gap);
	const out = new Map<number, string>();
	const used = new Set<string>();
	for (const o of options) {
		if (out.has(o.item) || used.has(o.id)) continue;
		out.set(o.item, o.id);
		used.add(o.id);
	}
	return out;
}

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
	/** With requireName, the text must be the name itself, ignoring case, spacing and punctuation. */
	exactName?: boolean;
	/** Accept any amount, for payments whose ledger amount differs (Wise). Use it with requireName. */
	anyAmount?: boolean;
	/** With anyAmount, only candidates no bigger than the item: a grant's top-ups only raise it. */
	atMost?: boolean;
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
		for (const c of opts.anyAmount ? candidates : (byAmount.get(it.amount) ?? [])) {
			if (c.at < it.at - opts.before || c.at > it.at + opts.after) continue;
			if (opts.atMost && c.amount > it.amount) continue;
			const named = opts.exactName ? !!it.name && norm(c.text) === norm(it.name) : mentions(c.text, it.name);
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

export interface GrantForCard {
	id: string;
	/** Who received it, plus anything else the card must share (the org). */
	owner: string;
	at: number;
}

export interface CardForGrant {
	id: string;
	owner: string;
	at: number;
}

/**
 * Works out which of a person's cards came from their card grants. HCB issues
 * a grant's card when the grant is accepted, so walking their cards in issue
 * order, a card belongs to a grant created at or before it that has no card
 * yet. When exactly one grant fits, that's the pair. When several fit (grants
 * sent together, accepted in any order) the card is a grant card but it isn't
 * clear whose, so it goes in `ambiguous`. Cards no open grant fits are left out.
 */
export function pairGrantsToCards(grants: GrantForCard[], cards: CardForGrant[]) {
	const people = new Map<string, { grants: GrantForCard[]; cards: CardForGrant[] }>();
	const person = (k: string) => people.get(k) ?? people.set(k, { grants: [], cards: [] }).get(k)!;
	for (const g of grants) person(g.owner).grants.push(g);
	for (const c of cards) if (people.has(c.owner)) person(c.owner).cards.push(c);
	const pairs = new Map<string, string>();
	const ambiguous = new Set<string>();
	for (const p of people.values()) {
		const open = new Set(p.grants);
		for (const card of p.cards.sort((a, b) => a.at - b.at)) {
			const fits = [...open].filter((g) => g.at <= card.at);
			if (fits.length === 1) {
				pairs.set(fits[0].id, card.id);
				open.delete(fits[0]);
			} else if (fits.length > 1) ambiguous.add(card.id);
		}
	}
	return { pairs, ambiguous };
}

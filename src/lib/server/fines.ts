import { sql } from './db.ts';
// The Fines org (org_NOuVez) takes money back from YSWS programs when a project they paid for gets deleted.
// Otter (https://otter.shymike.dev) matches each fine to the deleted projects, so this reads its fines API.
const OTTER = 'https://otter.shymike.dev/api/v1/fines';
const TTL = 10 * 60_000;

/** The Fines org's slug on HCB. */
export const FINES_ORG = 'fines';

export interface DeletedProject {
	id: number;
	ysws: string;
	approved_at: number | null;
	code_url: string | null;
	demo_url: string | null;
	country_code: string | null;
	description: string | null;
	github_username: string | null;
	display_name: string | null;
	true_hours: number | null;
	archived_repo: string | null;
	archived_demo: string | null;
}

export interface Fine {
	transaction_id: string;
	amount_cents: number;
	ysws: string | null;
	memo: string;
	date: string;
	projects: DeletedProject[];
}

let cache: { at: number; fines: Fine[] } | null = null;
let inflight: Promise<Fine[]> | null = null;

async function fetchAll(): Promise<Fine[]> {
	const fines: Fine[] = [];
	for (let page = 1; page < 50; page++) {
		const res = await fetch(`${OTTER}?limit=100&page=${page}`, { signal: AbortSignal.timeout(15_000) });
		if (!res.ok) throw new Error(`otter fines: HTTP ${res.status}`);
		const body = (await res.json()) as { data: Fine[]; total: number; per_page: number };
		fines.push(...body.data);
		if (!body.data.length || page * body.per_page >= body.total) break;
	}
	return fines;
}

/** Every fine, newest first, or null when Otter can't be reached and nothing is cached. */
export async function otterFines(): Promise<Fine[] | null> {
	if (cache && Date.now() - cache.at < TTL) return cache.fines;
	inflight ??= fetchAll().finally(() => (inflight = null));
	try {
		const fines = await inflight;
		cache = { at: Date.now(), fines };
		return fines;
	} catch (err) {
		console.warn(String(err));
		return cache?.fines ?? null;
	}
}

/** The fine behind this transaction, or behind the other side of its transfer. */
export async function fineFor(ids: (string | null)[]): Promise<Fine | null> {
	const want = ids.filter((id): id is string => !!id);
	if (!want.length) return null;
	const all = await otterFines();
	return all?.find((f) => want.includes(f.transaction_id)) ?? null;
}

// ---- The fines ledger, from our own copy of the Fines org's transactions ----
// A spot check that removes hours fines the program $12 an hour. The program earns $8.50 an hour of it back by
// re-processing the project, and HQ also sends back fines it got wrong. Both come back as "Transfer from Fines
// to <program>". See https://news.hackclub.com (@lfd, "What a Quality and Integrity Manager Actually Does").

export interface LedgerFine {
	txn_id: string;
	date: string;
	amount_cents: number;
	memo: string;
	org_id: string | null;
	org_slug: string | null;
	org_name: string;
	/** Money sent back against this fine so far. */
	back_cents: number;
	back_txns: { txn_id: string; date: string; amount_cents: number }[];
	state: 'open' | 'partly' | 'resolved';
	projects: DeletedProject[];
}

const RESOLVED = 8.5 / 12 - 0.005;

const key = (s: string) => s.toLowerCase().replace(/^transfer from\s+/, '').replace(/^fines to\s+/, '').replace(/[^a-z0-9]/g, '');

/** Every fine with what came back against it, newest first. Pass an org id for just that program's. */
export async function finesLedger(orgId?: string) {
	const rows = await sql<{ id: string; date: string; amount_cents: number; memo: string; other: string | null; slug: string | null; name: string | null }[]>`
		select t.id, t.date::text, t.amount_cents::float8 as amount_cents, coalesce(t.memo, '') as memo,
			o.other_org_id as other, oo.slug, oo.name
		from transactions t
		join orgs f on f.id = t.org_id and f.slug = ${FINES_ORG}
		left join objects o on o.id = t.raw->'transfer'->>'id' and o.org_id = t.org_id
		left join orgs oo on oo.id = o.other_org_id
		where t.deleted_at is null and t.amount_cents <> 0
		-- When it happened, not the posting date: HQ often sends a fine back and fines again the same week, and
		-- the posting dates can put the new fine before the refund of the old one. On a tie, fines come first.
		order by coalesce(t.occurred_at, t.date::timestamptz), t.amount_cents < 0, t.id
	`;
	// Refunds have no transfer object on this side, so money back finds its fines by the program name in the memo.
	// (Two orgs can share a name, like the two "YSWS - Expedition"s, so it's the memo, not the org, that pairs them.)

	const fines: LedgerFine[] = [];
	const open = new Map<string, LedgerFine[]>();
	const otter = new Map((await otterFines())?.map((f) => [f.transaction_id, f.projects]) ?? []);
	const strays: { txn_id: string; date: string; amount_cents: number; org_name: string }[] = [];

	for (const r of rows) {
		const k = key(r.memo);
		const org = r.other ? { id: r.other, slug: r.slug, name: r.name } : null;
		const program = k;
		const name = org?.name ?? r.memo.replace(/^Transfer from (Fines to )?/i, '');
		if (r.amount_cents > 0) {
			const f: LedgerFine = {
				txn_id: r.id, date: r.date, amount_cents: r.amount_cents, memo: r.memo,
				org_id: org?.id ?? null, org_slug: org?.slug ?? null, org_name: name,
				back_cents: 0, back_txns: [], state: 'open', projects: otter.get(r.id) ?? []
			};
			fines.push(f);
			open.set(program, [...(open.get(program) ?? []), f]);
			continue;
		}
		// Money back: first a fine of exactly this amount (a fine HQ took back whole), newest first,
		// then whatever is still open, oldest first.
		let left = -r.amount_cents;
		const list = open.get(program) ?? [];
		const exact = list.findLast((f) => f.back_cents === 0 && f.amount_cents === left);
		for (const f of exact ? [exact] : list) {
			if (left <= 0) break;
			const take = Math.min(left, f.amount_cents - f.back_cents);
			if (take <= 0) continue;
			f.back_cents += take;
			f.back_txns.push({ txn_id: r.id, date: r.date, amount_cents: take });
			left -= take;
		}
		if (left > 0) strays.push({ txn_id: r.id, date: r.date, amount_cents: left, org_name: name });
	}
	// Re-processing earns back $8.50 of each $12, so a fine is resolved once that much is back.
	for (const f of fines) f.state = f.back_cents === 0 ? 'open' : f.back_cents >= f.amount_cents * RESOLVED ? 'resolved' : 'partly';

	const mine = orgId ? fines.filter((f) => f.org_id === orgId) : fines;
	return { fines: mine.reverse(), strays: orgId ? [] : strays };
}

export interface ProgramFines {
	org_id: string | null;
	org_slug: string | null;
	org_name: string;
	count: number;
	open: number;
	fined_cents: number;
	back_cents: number;
	last: string;
}

export function byProgram(fines: LedgerFine[]): ProgramFines[] {
	const m = new Map<string, ProgramFines>();
	for (const f of fines) {
		const k = f.org_id ?? f.org_name;
		const p = m.get(k) ?? { org_id: f.org_id, org_slug: f.org_slug, org_name: f.org_name, count: 0, open: 0, fined_cents: 0, back_cents: 0, last: f.date };
		p.count++;
		if (f.state !== 'resolved') p.open++;
		p.fined_cents += f.amount_cents;
		p.back_cents += f.back_cents;
		if (f.date > p.last) p.last = f.date;
		m.set(k, p);
	}
	return [...m.values()].sort((a, b) => b.fined_cents - b.back_cents - (a.fined_cents - a.back_cents));
}

/** How many fines this org has paid (every fine, for the Fines org), without building the ledger. */
export async function fineCount(org: { id: string; slug: string }) {
	const [r] = await sql<{ n: number }[]>`
		select count(*)::int as n from objects o join orgs f on f.id = o.org_id and f.slug = ${FINES_ORG}
		where o.kind = 'transfer' and (${org.slug === FINES_ORG} or o.other_org_id = ${org.id})
	`;
	return r.n;
}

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

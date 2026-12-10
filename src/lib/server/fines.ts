// The Fines org (org_NOuVez) takes money back from YSWS programs when a project they paid for gets deleted.
// Otter (https://otter.shymike.dev) matches each fine to the deleted projects, so this reads its fines API.
const OTTER = 'https://otter.shymike.dev/api/v1/fines';
const TTL = 10 * 60_000;

export const FINES_ORG = 'org_NOuVez';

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

const PER_PAGE = 25;

export async function finesPage(page: number, only: boolean) {
	const all = await otterFines();
	if (!all) return null;
	const list = only ? all.filter((f) => f.projects.length) : all;
	const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
	const p = Math.min(Math.max(1, page), pages);
	return {
		rows: list.slice((p - 1) * PER_PAGE, p * PER_PAGE),
		page: p,
		pages,
		total: all.length,
		matched: all.filter((f) => f.projects.length).length,
		projects: all.reduce((n, f) => n + f.projects.length, 0)
	};
}

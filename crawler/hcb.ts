// Small client for HCB's public v3 API with a shared rate limiter.
//
// HCB allows 1000 requests per 5 minutes per IP. We stay well under that
// (the IP is usually shared with someone's browser) and pause everything
// when a 429 comes back.

export const API = 'https://hcb.hackclub.com/api/v3';
const USER_AGENT = 'hcbsearch-crawler';

export const EXPAND = [
	'card_charge',
	'ach_transfer',
	'wise_transfer',
	'wire_transfer',
	'donation',
	'transfer',
	'check',
	'invoice',
	'check_deposit',
	'reimbursed_expense',
	'hcb_fee'
].join(',');

export interface LimiterOptions {
	maxRequests: number;
	windowMs: number;
	concurrency: number;
}

export class Limiter {
	private stamps: number[] = [];
	private active = 0;
	private waiting: (() => void)[] = [];
	private pausedUntil = 0;
	total = 0;

	constructor(private opts: LimiterOptions) {}

	pause(ms: number) {
		this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
	}

	async run<T>(fn: () => Promise<T>): Promise<T> {
		await this.acquire();
		try {
			return await fn();
		} finally {
			this.active--;
			this.waiting.shift()?.();
		}
	}

	private async acquire() {
		while (this.active >= this.opts.concurrency) {
			await new Promise<void>((r) => this.waiting.push(r));
		}
		this.active++;
		for (;;) {
			const now = Date.now();
			if (now < this.pausedUntil) {
				await sleep(this.pausedUntil - now);
				continue;
			}
			this.stamps = this.stamps.filter((t) => now - t < this.opts.windowMs);
			if (this.stamps.length < this.opts.maxRequests) break;
			await sleep(this.stamps[0] + this.opts.windowMs - now + 10);
		}
		this.stamps.push(Date.now());
		this.total++;
	}
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const limiter = new Limiter({
	maxRequests: Number(process.env.HCB_MAX_REQUESTS ?? 600),
	windowMs: 5 * 60 * 1000,
	concurrency: Number(process.env.HCB_CONCURRENCY ?? 6)
});

export class HttpError extends Error {
	constructor(
		public status: number,
		url: string
	) {
		super(`HTTP ${status} for ${url}`);
	}
}

export interface Page<T> {
	items: T[];
	total: number | null;
	totalPages: number | null;
}

export async function getOne<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
	const res = await request(path, params);
	return (await res.json()) as T;
}

export async function getPage<T>(path: string, params: Record<string, string | number> = {}): Promise<Page<T>> {
	const res = await request(path, params);
	const header = (name: string) => {
		const v = res.headers.get(name);
		return v === null ? null : Number(v);
	};
	return {
		items: (await res.json()) as T[],
		total: header('x-total'),
		totalPages: header('x-total-pages')
	};
}

async function request(path: string, params: Record<string, string | number>): Promise<Response> {
	const url = new URL(API + path);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

	for (let attempt = 0; ; attempt++) {
		try {
			const res = await limiter.run(() =>
				fetch(url, {
					headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
					signal: AbortSignal.timeout(60_000)
				})
			);
			if (res.status === 429) {
				const wait = Number(res.headers.get('retry-after') ?? 60) * 1000;
				console.warn(`429 from HCB, pausing ${wait / 1000}s`);
				limiter.pause(wait);
				continue;
			}
			if (!res.ok) throw new HttpError(res.status, url.toString());
			return res;
		} catch (err) {
			const retryable = !(err instanceof HttpError) || err.status >= 500;
			if (!retryable || attempt >= 4) throw err;
			const wait = 2000 * 2 ** attempt;
			console.warn(`${(err as Error).message}, retrying in ${wait / 1000}s`);
			await sleep(wait);
		}
	}
}

// Small client for HCB's public v3 API with a shared rate limiter.
//
// HCB allows 1000 requests per 5 minutes per IP. We stay well under that
// (the IP is usually shared with someone's browser) and pause everything
// when a 429 comes back.
import type { z } from 'zod';
import { MAX_REQUESTS } from '../src/lib/server/limits';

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
	/** Cap per minute too, so a fresh window doesn't go out in one burst. */
	perMinute?: number;
}

export class Limiter {
	private stamps: number[] = [];
	private active = 0;
	private waiting: (() => void)[] = [];
	private pausedUntil = 0;
	private unflushed: number[] = [];
	total = 0;

	constructor(private opts: LimiterOptions) {}

	/** Adds requests made earlier (by a previous process) to the window. */
	seed(stamps: number[]) {
		this.stamps.push(...stamps);
		this.stamps.sort((a, b) => a - b);
	}

	/** Timestamps of requests made since the last call. */
	takeUnflushed(): number[] {
		const out = this.unflushed;
		this.unflushed = [];
		return out;
	}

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
			if (this.stamps.length >= this.opts.maxRequests) {
				await sleep(this.stamps[0] + this.opts.windowMs - now + 10);
				continue;
			}
			const perMinute = this.opts.perMinute;
			if (perMinute) {
				const lastMinute = this.stamps.filter((t) => now - t < 60_000);
				if (lastMinute.length >= perMinute) {
					await sleep(lastMinute[0] + 60_000 - now + 10);
					continue;
				}
			}
			break;
		}
		const at = Date.now();
		this.stamps.push(at);
		this.unflushed.push(at);
		this.total++;
	}
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export { MAX_REQUESTS };

export const limiter = new Limiter({
	maxRequests: MAX_REQUESTS,
	windowMs: 5 * 60 * 1000,
	concurrency: Number(process.env.HCB_CONCURRENCY ?? 8),
	perMinute: Math.ceil(MAX_REQUESTS / 5)
});

/**
 * Shares the rate window across processes and restarts: seeds the limiter
 * with requests logged in the last 5 minutes, then logs ours every few seconds.
 */
export async function startRequestLog() {
	const { sql } = await import('../src/lib/server/db');
	const rows = await sql<{ minute: Date; n: number }[]>`
		select minute, n from hcb_requests where minute > now() - interval '6 minutes'
	`;
	const stamps: number[] = [];
	for (const r of rows) {
		// Spread each minute's requests across it.
		const start = r.minute.getTime();
		for (let i = 0; i < r.n; i++) stamps.push(start + Math.floor((i / r.n) * 60_000));
	}
	limiter.seed(stamps.filter((t) => t <= Date.now()));

	const flush = async () => {
		const byMinute = new Map<number, number>();
		for (const t of limiter.takeUnflushed()) {
			const m = Math.floor(t / 60_000) * 60_000;
			byMinute.set(m, (byMinute.get(m) ?? 0) + 1);
		}
		const rows = [...byMinute].map(([m, n]) => ({ minute: new Date(m), n }));
		if (!rows.length) return;
		await sql`
			insert into hcb_requests ${sql(rows)}
			on conflict (minute) do update set n = hcb_requests.n + excluded.n
		`;
		await sql`delete from hcb_requests where minute < now() - interval '1 day'`;
	};
	const timer = setInterval(() => flush().catch((err) => console.warn(`request log: ${err}`)), 5000);
	timer.unref();
	const stop = async () => {
		clearInterval(timer);
		await flush();
	};
	return { seeded: stamps.length, flush, stop };
}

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

/** An API response that doesn't look the way it used to: HCB changed something we read. */
export class ShapeError extends Error {
	constructor(
		public where: string,
		message: string
	) {
		super(`${where}: ${message}`);
	}
}

/** /organizations/org_R2Hv/transactions → /organizations/:id/transactions (ids mix in capitals or digits, names don't). */
export const endpointName = (path: string) => path.replace(/\/[a-z]+_(?=[a-z]*[A-Z0-9])[A-Za-z0-9]+/g, '/:id').replace(/\?.*/, '');

const describe = (error: z.ZodError) =>
	error.issues
		.slice(0, 3)
		.map((i) => `${i.path.join('.') || '(top)'}: ${i.message}`)
		.join('; ');

let recordError = async (where: string, message: string) => {
	const { sql } = await import('../src/lib/server/db');
	await sql`insert into api_errors (endpoint, message) values (${where}, ${message})`;
};

/** For tests: where shape errors go instead of the database. */
export function onShapeError(fn: typeof recordError) {
	recordError = fn;
}

/**
 * Checks one response against what we expect. A list where most items are off means HCB changed it,
 * so nothing from it is stored; a few odd items are left out and recorded.
 */
export async function checkShape<T>(where: string, body: unknown, schema: z.ZodType<T>, list: true): Promise<T[]>;
export async function checkShape<T>(where: string, body: unknown, schema: z.ZodType<T>, list: false): Promise<T>;
export async function checkShape<T>(where: string, body: unknown, schema: z.ZodType<T>, list: boolean) {
	if (!list) {
		const r = schema.safeParse(body);
		if (r.success) return body as T;
		const message = describe(r.error);
		await recordError(where, message);
		throw new ShapeError(where, message);
	}
	if (!Array.isArray(body)) {
		await recordError(where, 'not a list');
		throw new ShapeError(where, 'not a list');
	}
	const good: T[] = [];
	const bad: string[] = [];
	for (const item of body) {
		const r = schema.safeParse(item);
		if (r.success) good.push(item as T);
		else bad.push(`${(item as { id?: unknown })?.id ?? '?'}: ${describe(r.error)}`);
	}
	if (!bad.length) return good;
	if (bad.length * 2 > body.length) {
		const message = `${bad.length} of ${body.length} items off, e.g. ${bad[0]}`;
		await recordError(where, message);
		throw new ShapeError(where, message);
	}
	for (const b of bad.slice(0, 3)) await recordError(where, `left out ${b}`);
	console.warn(`${where}: left out ${bad.length} of ${body.length} items, e.g. ${bad[0]}`);
	return good;
}

export async function getOne<T>(
	path: string,
	schema: z.ZodType<T>,
	params: Record<string, string | number> = {},
	headers: Record<string, string> = {}
): Promise<T> {
	const res = await request(path, params, 'application/json', headers);
	return checkShape(endpointName(path), await res.json(), schema, false);
}

export async function getPage<T>(path: string, schema: z.ZodType<T>, params: Record<string, string | number> = {}): Promise<Page<T>> {
	const res = await request(path, params);
	const header = (name: string) => {
		const v = res.headers.get(name);
		return v === null ? null : Number(v);
	};
	return {
		items: await checkShape(endpointName(path), await res.json(), schema, true),
		total: header('x-total'),
		totalPages: header('x-total-pages')
	};
}

/** Throws when a CSV is missing a column we read. */
export async function checkColumns(where: string, csv: string, columns: readonly string[]) {
	const header = csv.slice(0, csv.search(/\r?\n|$/)).split(',').map((h) => h.replace(/^"|"$/g, '').trim());
	const missing = columns.filter((c) => !header.includes(c));
	if (!missing.length) return;
	const message = `missing columns ${missing.join(', ')}`;
	await recordError(where, message);
	throw new ShapeError(where, message);
}

/**
 * A non-API page on HCB, like an org's sub_organizations.csv. Returns null when
 * HCB answers with something else (an HTML page for orgs that aren't public).
 */
export async function getText(url: string, type: string): Promise<string | null> {
	const res = await request(url, {}, type);
	if (!res.headers.get('content-type')?.includes(type)) return null;
	return res.text();
}

export type HtmlPage = { html: string; redirect?: undefined } | { html?: undefined; redirect: string };

/** An HCB HTML page. Redirects aren't followed: the caller decides where they lead. */
export async function getHtml(url: string, headers: Record<string, string> = {}): Promise<HtmlPage> {
	const res = await request(url, {}, 'text/html', headers);
	if (res.status >= 300 && res.status < 400) return { redirect: new URL(res.headers.get('location') ?? '/', url).toString() };
	return { html: await res.text() };
}

// HCB counts requests in fixed 5 minute windows that start on the clock (12:00, 12:05, ...) and its
// 429s carry no Retry-After, so without one we wait for the next window.
const WINDOW = 5 * 60 * 1000;

export function retryAfter(header: string | null, now = Date.now()): number {
	const seconds = Number(header);
	if (header && Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
	return WINDOW - (now % WINDOW) + 1000;
}

async function request(
	path: string,
	params: Record<string, string | number>,
	accept = 'application/json',
	headers: Record<string, string> = {}
): Promise<Response> {
	const url = new URL(path.startsWith('https://') ? path : API + path);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

	for (let attempt = 0; ; attempt++) {
		try {
			const res = await limiter.run(() =>
				fetch(url, {
					headers: { ...headers, 'User-Agent': USER_AGENT, Accept: accept },
					// Non-API pages redirect to a form or login page when there's nothing to fetch.
					redirect: accept === 'application/json' ? 'follow' : 'manual',
					signal: AbortSignal.timeout(60_000)
				})
			);
			if (res.status === 429) {
				const wait = retryAfter(res.headers.get('retry-after'));
				console.warn(`429 from HCB, pausing ${wait / 1000}s`);
				limiter.pause(wait);
				continue;
			}
			const redirected = res.status >= 300 && res.status < 400 && accept !== 'application/json';
			if (!res.ok && !redirected) throw new HttpError(res.status, url.toString());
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

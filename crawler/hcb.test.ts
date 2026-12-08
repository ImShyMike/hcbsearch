import { describe, expect, test } from 'bun:test';
import { Limiter, retryAfter } from './hcb';

const run = (l: Limiter) => l.run(async () => Date.now());

describe('Limiter', () => {
	test('waits once the window is full', async () => {
		const l = new Limiter({ maxRequests: 3, windowMs: 300, concurrency: 10 });
		const start = Date.now();
		const times = await Promise.all([run(l), run(l), run(l), run(l)]);
		expect(times[2] - start).toBeLessThan(100);
		expect(times[3] - start).toBeGreaterThanOrEqual(290);
	});

	test('seeded requests from before count against the window', async () => {
		const l = new Limiter({ maxRequests: 2, windowMs: 300, concurrency: 10 });
		const now = Date.now();
		l.seed([now - 50, now - 10]);
		const t = await run(l);
		expect(t - now).toBeGreaterThanOrEqual(240);
	});

	test('logs each request once for flushing', async () => {
		const l = new Limiter({ maxRequests: 10, windowMs: 1000, concurrency: 10 });
		await Promise.all([run(l), run(l)]);
		expect(l.takeUnflushed()).toHaveLength(2);
		expect(l.takeUnflushed()).toHaveLength(0);
	});
});

describe('retryAfter', () => {
	test('uses the header when there is one', () => {
		expect(retryAfter('30')).toBe(30_000);
	});

	test('otherwise waits for the next 5 minute window', () => {
		const at = Date.UTC(2026, 11, 8, 12, 3, 20);
		expect(retryAfter(null, at)).toBe(100_000 + 1000);
		expect(retryAfter('', Date.UTC(2026, 11, 8, 12, 5))).toBe(300_000 + 1000);
	});
});

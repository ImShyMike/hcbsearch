import { expect, test } from 'bun:test';
import { changed, whenChanged } from './changes';

test('runs first, then only when something it reads changed', async () => {
	let runs = 0;
	const check = whenChanged(['cards', 'grants'], async () => ++runs);
	expect(await check()).toBe(1);
	expect(await check()).toBeNull();
	changed('orgs');
	changed('cards', 0);
	expect(await check()).toBeNull();
	changed('cards');
	expect(await check()).toBe(2);
	expect(await check()).toBeNull();
});

test('a change during a run makes it go again', async () => {
	let runs = 0;
	const check = whenChanged(['ledger'], async () => {
		if (++runs === 1) changed('ledger');
	});
	await check();
	await check();
	await check();
	expect(runs).toBe(2);
});

test('goes again after a failure, an unsettled result or maxAge', async () => {
	let fail = true;
	const flaky = whenChanged(['feed'], async () => {
		if (fail) throw new Error('down');
		return 'ok';
	});
	await expect(flaky()).rejects.toThrow('down');
	fail = false;
	expect(await flaky()).toBe('ok');

	const left = [2, 1, 0];
	const batches = whenChanged(['feed'], async () => left.shift(), { settled: (n) => n === 0 });
	expect([await batches(), await batches(), await batches(), await batches()]).toEqual([2, 1, 0, null]);

	const always = whenChanged(['feed'], async () => 'ran', { maxAge: 0 });
	expect([await always(), await always()]).toEqual(['ran', 'ran']);
});

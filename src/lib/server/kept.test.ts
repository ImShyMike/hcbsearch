import { expect, setSystemTime, test } from 'bun:test';
import { kept } from './kept';

const counter = () => {
	let n = 0;
	return async (_key = 'a') => ++n;
};

test('a kept result is reused until it expires', async () => {
	const get = kept(1000, counter());
	expect(await get()).toBe(1);
	expect(await get()).toBe(1);
});

test('an expired result is still returned while a new one loads', async () => {
	setSystemTime(new Date('2026-01-01T00:00:00Z'));
	const get = kept(1000, counter());
	expect(await get()).toBe(1);
	setSystemTime(new Date('2026-01-01T00:00:02Z'));
	expect(await get()).toBe(1);
	await Bun.sleep(0);
	expect(await get()).toBe(2);
	setSystemTime();
});

test('each key is kept on its own', async () => {
	const get = kept(1000, counter(), (key = 'a') => key);
	expect(await get('a')).toBe(1);
	expect(await get('b')).toBe(2);
	expect(await get('a')).toBe(1);
});

test('a failed first load is tried again on the next call', async () => {
	let fail = true;
	const get = kept(1000, async () => {
		if (fail) throw new Error('down');
		return 'up';
	});
	expect(get()).rejects.toThrow('down');
	fail = false;
	expect(await get()).toBe('up');
});

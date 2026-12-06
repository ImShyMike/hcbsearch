import { expect, test } from 'bun:test';
import { mentions, pairByTime } from './match';

const DAY = 86_400_000;
const t0 = Date.parse('2026-11-01T12:00:00Z');

test('mentions ignores case, spacing and punctuation', () => {
	expect(mentions('CHECK TO ADA LOVELACE', 'Ada Lovelace')).toBe(true);
	expect(mentions('Corner Cafe', 'CORNER CAFE.')).toBe(true);
	expect(mentions('anything', null)).toBe(false);
	expect(mentions('anything', '')).toBe(false);
});

test('pairByTime: same amount inside the window, one to one', () => {
	const pairs = pairByTime(
		[
			{ at: t0, amount: 4000, name: null },
			{ at: t0, amount: 4000, name: null },
			{ at: t0, amount: 999, name: null }
		],
		[
			{ id: 'a', at: t0 + 3 * DAY, amount: 4000, text: '' },
			{ id: 'b', at: t0 + 1 * DAY, amount: 4000, text: '' },
			{ id: 'late', at: t0 + 40 * DAY, amount: 999, text: '' }
		],
		{ before: 2 * DAY, after: 30 * DAY }
	);
	expect(pairs.get(0)).toBe('b');
	expect(pairs.get(1)).toBe('a');
	expect(pairs.has(2)).toBe(false);
});

test('pairByTime: a name match beats a closer date', () => {
	const pairs = pairByTime(
		[{ at: t0, amount: 4000, name: 'Ada Lovelace' }],
		[
			{ id: 'close', at: t0, amount: 4000, text: 'PAYPAL INST XFER' },
			{ id: 'named', at: t0 + 3 * DAY, amount: 4000, text: 'ADA LOVELACE IAT PAYPAL' }
		],
		{ before: DAY, after: 30 * DAY }
	);
	expect(pairs.get(0)).toBe('named');
});

test('pairByTime: requireName skips unnamed candidates', () => {
	const pairs = pairByTime(
		[{ at: t0, amount: -494, name: 'CORNER CAFE' }],
		[{ id: 'x', at: t0, amount: -494, text: 'SOMEWHERE ELSE' }],
		{ before: 5 * DAY, after: DAY, requireName: true }
	);
	expect(pairs.size).toBe(0);
});

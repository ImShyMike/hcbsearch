import { expect, test } from 'bun:test';
import { mentions, pairByTime, pairGrantsToCards } from './match';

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

test('pairGrantsToCards: one open grant pairs, several only mark the card', () => {
	const { pairs, ambiguous } = pairGrantsToCards(
		[
			{ id: 'g1', owner: 'ada', at: t0 },
			{ id: 'g2', owner: 'ada', at: t0 + 5 * DAY },
			{ id: 'g3', owner: 'ada', at: t0 + 5 * DAY },
			{ id: 'g4', owner: 'bob', at: t0 }
		],
		[
			{ id: 'old', owner: 'ada', at: t0 - 10 * DAY },
			{ id: 'c1', owner: 'ada', at: t0 + DAY },
			{ id: 'c2', owner: 'ada', at: t0 + 6 * DAY },
			{ id: 'c3', owner: 'ada', at: t0 + 6 * DAY + 60_000 },
			{ id: 'other', owner: 'cy', at: t0 }
		]
	);
	expect(pairs).toEqual(new Map([['g1', 'c1']]));
	expect([...ambiguous].sort()).toEqual(['c2', 'c3']);
});

test('pairByTime: anyAmount pairs a named candidate whatever its amount', () => {
	const pairs = pairByTime(
		[{ at: t0, amount: 2000, name: 'Grace Hopper' }],
		[
			{ id: 'other', at: t0, amount: 2000, text: 'Wise transfer to Ada Lovelace' },
			{ id: 'converted', at: t0 + DAY, amount: 2634, text: 'Wise transfer to Grace Hopper' }
		],
		{ before: 2 * DAY, after: 30 * DAY, requireName: true, anyAmount: true }
	);
	expect(pairs.get(0)).toBe('converted');
});

test('pairByTime: a topped-up grant pairs with the funding row that names its recipient', () => {
	// The grant list shows "Grace H" and the current amount, the ledger the full name and the first amount.
	const pairs = pairByTime(
		[{ at: t0, amount: 42000, name: 'Grace H' }],
		[
			{ id: 'someone-else', at: t0, amount: 4000, text: 'Grant to Ada Lovelace' },
			{ id: 'funding', at: t0 + DAY, amount: 4000, text: 'Grant to Grace Hopper' }
		],
		{ before: DAY, after: 3 * DAY, requireName: true, anyAmount: true, atMost: true }
	);
	expect(pairs.get(0)).toBe('funding');
});

test("pairByTime: exactName tells a grant's funding from its top-up", () => {
	const pairs = pairByTime(
		[{ at: t0, amount: 4000, name: 'Grant to Grace Hopper' }],
		[
			{ id: 'topup', at: t0, amount: 4000, text: 'Topup of grant to Grace Hopper' },
			{ id: 'funding', at: t0 + DAY, amount: 4000, text: 'Grant to Grace Hopper' }
		],
		{ before: DAY, after: 3 * DAY, requireName: true, exactName: true }
	);
	expect(pairs.get(0)).toBe('funding');
});

test('pairByTime: atMost keeps two grants to one person from crossing', () => {
	// Grants of $17 and $32, first funded with $10 and $30.
	const pairs = pairByTime(
		[
			{ at: t0, amount: 1700, name: 'Ada' },
			{ at: t0, amount: 3200, name: 'Ada' }
		],
		[
			{ id: 'thirty', at: t0, amount: 3000, text: 'Grant to Ada' },
			{ id: 'ten', at: t0 + 1000, amount: 1000, text: 'Grant to Ada' }
		],
		{ before: DAY, after: 3 * DAY, requireName: true, anyAmount: true, atMost: true }
	);
	expect(pairs).toEqual(new Map([[0, 'ten'], [1, 'thirty']]));
});

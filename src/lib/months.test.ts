import { describe, expect, test } from 'bun:test';
import { chartEnd, fillMonths, weekStart, withBalance } from './months.ts';

describe('fillMonths', () => {
	test('fills gaps up to the end month, across a new year', () => {
		const m = fillMonths(
			[
				{ month: '2025-11', inflow: 100, outflow: 0 },
				{ month: '2026-02', inflow: 0, outflow: 40 }
			],
			'2026-03'
		);
		expect(m.map((x) => x.month)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02', '2026-03']);
		expect(m[1]).toEqual({ month: '2025-12', inflow: 0, outflow: 0 });
		expect(m[3].outflow).toBe(40);
	});

	test('nothing in, nothing out', () => {
		expect(fillMonths([], '2026-03')).toEqual([]);
	});

	test('keeps rows dated after the end month', () => {
		expect(fillMonths([{ month: '2026-04', inflow: 1, outflow: 0 }], '2026-03').map((x) => x.month)).toEqual(['2026-04']);
	});
});

describe('weeks', () => {
	test('weeks start on Monday', () => {
		expect(weekStart('2026-12-07')).toBe('2026-12-07');
		expect(weekStart('2026-12-13')).toBe('2026-12-07');
		expect(weekStart('2027-01-01')).toBe('2026-12-28');
	});

	test('fills weeks across a new year', () => {
		const w = fillMonths([{ month: '2026-12-21', inflow: 5, outflow: 0 }], '2027-01-04', 'week');
		expect(w.map((x) => x.month)).toEqual(['2026-12-21', '2026-12-28', '2027-01-04']);
	});
});

describe('withBalance', () => {
	test('ends on the current balance and works backwards', () => {
		const m = withBalance(
			[
				{ month: '2026-01', inflow: 100, outflow: 0 },
				{ month: '2026-02', inflow: 0, outflow: 30 },
				{ month: '2026-03', inflow: 10, outflow: 0 }
			],
			80
		);
		expect(m.map((x) => x.balance)).toEqual([100, 70, 80]);
	});
});

describe('chartEnd', () => {
	const today = new Date('2026-12-08T12:00:00Z');
	test('runs to this period while there is recent activity', () => {
		expect(chartEnd([{ month: '2026-01' }, { month: '2026-10' }], 'month', today)).toBe('2026-12');
	});
	test('stops at the last period after more than two quiet months', () => {
		expect(chartEnd([{ month: '2024-03' }, { month: '2024-05' }], 'month', today)).toBe('2024-05');
		expect(chartEnd([{ month: '2026-09-07' }], 'week', today)).toBe('2026-09-07');
	});
	test('an empty history ends now', () => {
		expect(chartEnd([], 'week', today)).toBe('2026-12-07');
	});
});

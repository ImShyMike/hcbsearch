import { describe, expect, test } from 'bun:test';
import { fillMonths, withBalance } from './months.ts';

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

import { describe, expect, test } from 'bun:test';
import { bucketLabel, bucketStart, buckets, dayNum, nextBucket } from './time-buckets.ts';

describe('bucketStart', () => {
	test('weeks start on Monday', () => {
		expect(bucketStart('2025-03-03', 'week')).toBe('2025-03-03'); // a Monday
		expect(bucketStart('2025-03-09', 'week')).toBe('2025-03-03'); // that Sunday
		expect(bucketStart('2025-03-10', 'week')).toBe('2025-03-10');
		expect(bucketStart('2025-01-01', 'week')).toBe('2024-12-30'); // across a new year
		expect(bucketStart('1970-01-01', 'week')).toBe('1969-12-29');
	});
	test('months and years', () => {
		expect(bucketStart('2024-02-29', 'month')).toBe('2024-02-01');
		expect(bucketStart('2024-12-31', 'year')).toBe('2024-01-01');
	});
});

describe('nextBucket', () => {
	test('rolls over months and years', () => {
		expect(nextBucket('2024-12-01', 'month')).toBe('2025-01-01');
		expect(nextBucket('2024-01-01', 'year')).toBe('2025-01-01');
		expect(nextBucket('2024-02-28', 'day')).toBe('2024-02-29');
		expect(nextBucket('2024-12-30', 'week')).toBe('2025-01-06');
	});
});

describe('buckets', () => {
	const rows = [
		{ d: '2025-01-01', n: 1, cents: 100 },
		{ d: '2025-01-05', n: 2, cents: 200 },
		{ d: '2025-01-06', n: 4, part: 1 },
		{ d: '2025-03-01', n: 8 }
	];
	test('adds days into weeks and fills gaps', () => {
		const out = buckets(rows, 'week', dayNum('2025-01-01'), dayNum('2025-01-20'));
		expect(out.map((b) => [b.d, b.n, b.cents])).toEqual([
			['2024-12-30', 3, 300],
			['2025-01-06', 4, 0],
			['2025-01-13', 0, 0]
		]);
		expect(out[1].part).toBe(1);
	});
	test('a bucket cut by the range edge still gets its whole sum', () => {
		const out = buckets(rows, 'month', dayNum('2025-01-04'), dayNum('2025-03-02'));
		expect(out.map((b) => [b.d, b.n])).toEqual([
			['2025-01-01', 7],
			['2025-02-01', 0],
			['2025-03-01', 8]
		]);
	});
});

test('bucketLabel', () => {
	expect(bucketLabel('2025-03-03', 'day')).toBe('Mon, Mar 3, 2025');
	expect(bucketLabel('2025-03-03', 'week')).toBe('Week of Mar 3, 2025');
	expect(bucketLabel('2025-03-01', 'month')).toBe('March 2025');
	expect(bucketLabel('2025-01-01', 'year')).toBe('2025');
});

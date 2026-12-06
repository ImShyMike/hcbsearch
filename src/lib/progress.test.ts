import { describe, expect, test } from 'bun:test';
import { addSample, durationLabel, eta, lastChange, type Sample } from './progress.ts';

const MIN = 60_000;

describe('addSample', () => {
	test('keeps 15 minutes, plus one sample just before', () => {
		let s: Sample[] = [];
		for (let m = 0; m <= 30; m++) s = addSample(s, m * MIN, m);
		expect(s[0].t).toBe(14 * MIN);
		expect(s.at(-1)!.t).toBe(30 * MIN);
	});

	test('ignores a sample that is not newer', () => {
		const s = addSample(addSample([], 1000, 1), 1000, 5);
		expect(s).toEqual([{ t: 1000, v: 1 }]);
	});
});

test('lastChange', () => {
	expect(lastChange([{ t: 0, v: 1 }])).toBeNull();
	expect(lastChange([{ t: 0, v: 1 }, { t: 10, v: 4 }])).toBe(3);
});

describe('eta', () => {
	test('needs a minute of samples', () => {
		expect(eta([{ t: 0, v: 0 }, { t: 30_000, v: 10 }], 100)).toEqual({ kind: 'measuring' });
	});
	test('done, stalled and a real estimate', () => {
		expect(eta([{ t: 0, v: 100 }], 100)).toEqual({ kind: 'done' });
		expect(eta([{ t: 0, v: 5 }, { t: 2 * MIN, v: 5 }], 100)).toEqual({ kind: 'stalled' });
		// 10 per minute, 80 to go: 8 minutes.
		expect(eta([{ t: 0, v: 0 }, { t: 2 * MIN, v: 20 }], 100)).toEqual({ kind: 'eta', ms: 8 * MIN });
	});
});

test('durationLabel', () => {
	expect(durationLabel(20_000)).toBe('under a minute');
	expect(durationLabel(12 * MIN)).toBe('about 12m');
	expect(durationLabel(200 * MIN)).toBe('about 3h 20m');
	expect(durationLabel(120 * MIN)).toBe('about 2h');
	expect(durationLabel(72 * 60 * MIN)).toBe('about 3 days');
});

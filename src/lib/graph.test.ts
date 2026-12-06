import { expect, test } from 'bun:test';
import { flows, radius } from './graph';

test('flows: totals both ways, partners sorted by money moved', () => {
	const f = flows([
		{ source: 'hq', target: 'a', amount: 500, count: 2 },
		{ source: 'a', target: 'hq', amount: 100, count: 1 },
		{ source: 'hq', target: 'b', amount: 1000, count: 1 }
	]);
	expect(f.get('hq')).toMatchObject({ sent: 1500, received: 100 });
	expect(f.get('hq')!.partners.map((p) => p.id)).toEqual(['b', 'a']);
	expect(f.get('a')!.partners).toEqual([{ id: 'hq', sent: 100, received: 500 }]);
});

test('radius', () => {
	expect(radius(0, 100)).toBe(2);
	expect(radius(100, 100)).toBe(24);
	expect(radius(5, 0)).toBe(2);
});

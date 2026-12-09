import { describe, expect, test } from 'bun:test';
import { FILTERS, inMode } from './syntax';
import { FILTER_KEYS, MODE_FILTERS } from './query';

describe('FILTERS', () => {
	test('lists every filter each mode takes, and only those', () => {
		const keys = (m: keyof typeof FILTERS) => FILTERS[m].map((f) => f.key).filter((k) => k !== 'in').sort();
		expect(keys('transactions')).toEqual([...FILTER_KEYS].sort());
		for (const [mode, taken] of Object.entries(MODE_FILTERS)) expect(keys(mode as keyof typeof MODE_FILTERS)).toEqual([...taken].sort());
	});

	test('every mode can switch with in:', () => {
		for (const specs of Object.values(FILTERS)) expect(specs.some((f) => f.key === 'in')).toBe(true);
	});
});

test('inMode', () => {
	expect(inMode('robotics in:orgs')).toEqual({ mode: 'orgs', q: 'robotics' });
	expect(inMode('in:people sam')).toEqual({ mode: 'users', q: 'sam' });
	expect(inMode('status:active IN:Cards')).toEqual({ mode: 'cards', q: 'status:active' });
	expect(inMode('in:transactions "grant to"')).toEqual({ mode: 'transactions', q: '"grant to"' });
	expect(inMode('acme in:records')).toEqual({ mode: 'records', q: 'acme' });
	expect(inMode('in:events kind:team')).toEqual({ mode: 'activity', q: 'kind:team' });
	expect(inMode('in:nowhere')).toBeNull();
	expect(inMode('pizza')).toBeNull();
});

test('in: comes first and only once in every mode', () => {
	for (const specs of Object.values(FILTERS)) {
		expect(specs[0].key).toBe('in');
		expect(specs.filter((f) => f.key === 'in')).toHaveLength(1);
	}
});

test('every is: value has a hint', () => {
	for (const specs of Object.values(FILTERS))
		for (const f of specs.filter((f) => f.key === 'is')) for (const v of f.values ?? []) expect(v.hint).toBeTruthy();
});

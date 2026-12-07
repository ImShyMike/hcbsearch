import { describe, expect, test } from 'bun:test';
import { addFilter, dateSpanDays, filterTokens, isPlainText, orgFilters, parseAmount, parseDateRange, parseQuery, tokenize, withoutToken } from './query';

describe('tokenize', () => {
	test('keeps quoted runs together', () => {
		expect(tokenize('uber user:"zach latta" "grant to"')).toEqual(['uber', 'user:"zach latta"', '"grant to"']);
	});
	test('collapses extra whitespace', () => {
		expect(tokenize('  a   b ')).toEqual(['a', 'b']);
	});
});

describe('parseQuery', () => {
	test('the example from the plan', () => {
		const q = parseQuery('uber user:"zach latta" org:hq amount:>50 after:2026-11-01');
		expect(q.errors).toEqual([]);
		expect(q.terms).toEqual([{ text: 'uber', neg: false }]);
		expect(q.filters).toEqual([
			{ key: 'user', value: 'zach latta', neg: false },
			{ key: 'org', value: 'hq', neg: false },
			{ key: 'amount', value: '>50', neg: false },
			{ key: 'after', value: '2026-11-01', neg: false }
		]);
	});
	test('negation on terms and filters', () => {
		const q = parseQuery('-pizza -type:transfer');
		expect(q.terms).toEqual([{ text: 'pizza', neg: true }]);
		expect(q.filters).toEqual([{ key: 'type', value: 'transfer', neg: true }]);
	});
	test('unknown keys stay free text', () => {
		expect(parseQuery('http://x.com note:hi').terms.map((t) => t.text)).toEqual(['http://x.com', 'note:hi']);
	});
	test('keys are case-insensitive', () => {
		expect(parseQuery('ORG:hq').filters[0]).toEqual({ key: 'org', value: 'hq', neg: false });
	});
	test('bad values become errors, not filters', () => {
		const q = parseQuery('amount:lots after:yesterday is:weird user:');
		expect(q.filters).toEqual([]);
		expect(q.errors).toHaveLength(4);
	});
	test('is:anonymous and is:deleted are valid filters', () => {
		expect(parseQuery('is:anonymous').filters).toEqual([{ key: 'is', value: 'anonymous', neg: false }]);
		expect(parseQuery('is:deleted').filters).toEqual([{ key: 'is', value: 'deleted', neg: false }]);
		expect(parseQuery('-is:feed').filters).toEqual([{ key: 'is', value: 'feed', neg: true }]);
		expect(parseQuery('is:missing-receipt').filters).toEqual([{ key: 'is', value: 'missing-receipt', neg: false }]);
	});
	test('grant takes a grant id', () => {
		expect(parseQuery('grant:3OIn1m').filters).toEqual([{ key: 'grant', value: '3OIn1m', neg: false }]);
	});
	test('card takes a card id', () => {
		expect(parseQuery('card:crd_0Xh1rE').filters).toEqual([{ key: 'card', value: 'crd_0Xh1rE', neg: false }]);
	});
	test('grant-status takes a status', () => {
		expect(parseQuery('-grant-status:Active').filters).toEqual([{ key: 'grant-status', value: 'Active', neg: true }]);
		expect(parseQuery('grant-status:pending').errors).toHaveLength(1);
	});

	test('category takes a slug or a quoted label', () => {
		expect(parseQuery('category:shipping-postage').filters).toEqual([{ key: 'category', value: 'shipping-postage', neg: false }]);
		expect(parseQuery('category:"Bank fees"').filters).toEqual([{ key: 'category', value: 'Bank fees', neg: false }]);
	});
	test('a quoted phrase is one term', () => {
		expect(parseQuery('"grant to"').terms).toEqual([{ text: 'grant to', neg: false }]);
	});
});

describe('parseAmount', () => {
	test('exact dollars and cents', () => {
		expect(parseAmount('50')).toEqual({ min: 5000, max: 5000 });
		expect(parseAmount('$1,234.5')).toEqual({ min: 123450, max: 123450 });
	});
	test('comparisons', () => {
		expect(parseAmount('>50')).toEqual({ min: 5001, max: null });
		expect(parseAmount('>=50')).toEqual({ min: 5000, max: null });
		expect(parseAmount('<10')).toEqual({ min: null, max: 999 });
		expect(parseAmount('<=10')).toEqual({ min: null, max: 1000 });
	});
	test('ranges, open or closed', () => {
		expect(parseAmount('100..500')).toEqual({ min: 10000, max: 50000 });
		expect(parseAmount('100..')).toEqual({ min: 10000, max: null });
		expect(parseAmount('..5')).toEqual({ min: null, max: 500 });
	});
	test('rejects junk', () => {
		for (const bad of ['', 'abc', '5..2', '..', '1.234', '-5']) expect(parseAmount(bad)).toBeNull();
	});
});

describe('parseDateRange', () => {
	test('day, month, year', () => {
		expect(parseDateRange('2026-11-05')).toEqual({ start: '2026-11-05', end: '2026-11-05' });
		expect(parseDateRange('2026-2')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
		expect(parseDateRange('2024-02')).toEqual({ start: '2024-02-01', end: '2024-02-29' });
		expect(parseDateRange('2026')).toEqual({ start: '2026-01-01', end: '2026-12-31' });
	});
	test('rejects impossible dates', () => {
		for (const bad of ['2026-13', '2026-02-30', 'nov', '26-11-01']) expect(parseDateRange(bad)).toBeNull();
	});
});

describe('dateSpanDays', () => {
	test('a week, a month, or no limit', () => {
		expect(dateSpanDays('after:2026-09-28 before:2026-10-04')).toBe(7);
		expect(dateSpanDays('on:2026-02')).toBe(28);
		expect(dateSpanDays('uber on:2026')).toBe(365);
		expect(dateSpanDays('after:2026-01-01')).toBeNull();
		expect(dateSpanDays('-on:2026-02')).toBeNull();
	});
});

describe('addFilter', () => {
	test('appends, quoting when needed', () => {
		expect(addFilter('uber', 'org', 'hq')).toBe('uber org:hq');
		expect(addFilter('', 'user', 'zach latta')).toBe('user:"zach latta"');
	});
	test('does not duplicate', () => {
		expect(addFilter('uber org:hq', 'org', 'hq')).toBe('uber org:hq');
	});
});

describe('filter tokens', () => {
	test('lists filters with their exact tokens', () => {
		expect(filterTokens('uber user:"zach latta" -is:feed').map((t) => t.token)).toEqual(['user:"zach latta"', '-is:feed']);
	});
	test('removes one token and keeps the rest', () => {
		expect(withoutToken('uber user:"zach latta" -is:feed', 'user:"zach latta"')).toBe('uber -is:feed');
		expect(withoutToken('uber', 'org:hq')).toBe('uber');
	});
	test('tells plain words from filter queries', () => {
		expect(isPlainText('zach latta')).toBe(true);
		expect(isPlainText('grant:3OIn1m')).toBe(false);
		expect(isPlainText('uber -lyft')).toBe(false);
		expect(isPlainText('')).toBe(false);
	});
});

describe('orgFilters', () => {
	test('pulls category and country out, keeps the words', () => {
		expect(orgFilters('robotics category:robotics_team country:"United States"')).toEqual({
			text: 'robotics',
			filters: [
				{ key: 'category', value: 'robotics_team' },
				{ key: 'country', value: 'United States' }
			]
		});
	});
	test('plain words stay plain', () => {
		expect(orgFilters('hack club')).toEqual({ text: 'hack club', filters: [] });
	});
});

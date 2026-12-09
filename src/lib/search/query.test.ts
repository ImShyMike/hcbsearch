import { describe, expect, test } from 'bun:test';
import { addFilter, dateSpanDays, filterToken, filterTokens, isPlainText, modeFilters, parseAmount, parseBalance, parseCount, parseDateRange, parseQuery, statusKey, tokenize, withoutToken } from './query';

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
			{ key: 'user', value: 'zach latta', neg: false, exact: true },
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
	test('status takes any word', () => {
		expect(parseQuery('status:"in transit"').filters).toEqual([{ key: 'status', value: 'in transit', neg: false }]);
		expect(parseQuery('status:>5').errors).toHaveLength(1);
		expect(statusKey(' In-Transit')).toBe('in_transit');
	});

	test('grant-status takes a status', () => {
		expect(parseQuery('-grant-status:Active').filters).toEqual([{ key: 'grant-status', value: 'Active', neg: true }]);
		expect(parseQuery('grant-status:pending').errors).toHaveLength(1);
	});

	test('category takes a slug or a quoted label', () => {
		expect(parseQuery('category:shipping-postage').filters).toEqual([{ key: 'category', value: 'shipping-postage', neg: false }]);
		expect(parseQuery('category:"Bank fees"').filters).toEqual([{ key: 'category', value: 'Bank fees', neg: false }]);
	});
	test('a quoted name matches the whole name', () => {
		expect(parseQuery('from:"Acme"').filters).toEqual([{ key: 'from', value: 'Acme', neg: false, exact: true }]);
		expect(parseQuery('from:acme').filters).toEqual([{ key: 'from', value: 'acme', neg: false }]);
		expect(parseQuery('-tag:"food"').filters).toEqual([{ key: 'tag', value: 'food', neg: true, exact: true }]);
		// Only names: a quoted memo or category still matches part of the text.
		expect(parseQuery('memo:"check to"').filters).toEqual([{ key: 'memo', value: 'check to', neg: false }]);
	});
	test('names are written quoted, so a clicked name matches whole', () => {
		expect(filterToken('from', 'Acme')).toBe('from:"Acme"');
		expect(filterToken('user', 'usr_abc')).toBe('user:usr_abc');
		expect(filterToken('type', 'donation')).toBe('type:donation');
		expect(addFilter('type:donation', 'to', 'Airtable')).toBe('type:donation to:"Airtable"');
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

describe('modeFilters', () => {
	test('pulls category and country out, keeps the words', () => {
		expect(modeFilters('orgs', 'robotics category:robotics_team country:"United States"')).toEqual({
			text: 'robotics',
			filters: [
				{ key: 'category', value: 'robotics_team', neg: false },
				{ key: 'country', value: 'United States', neg: false, exact: true }
			],
			errors: []
		});
	});
	test('plain words stay plain, quotes and all', () => {
		expect(modeFilters('orgs', '"hack club" foo:bar')).toEqual({ text: 'hack club foo:bar', filters: [], errors: [] });
	});
	test('negation and ranges', () => {
		expect(modeFilters('orgs', '-is:frozen balance:>1000 transactions:10..')).toEqual({
			text: '',
			filters: [
				{ key: 'is', value: 'frozen', neg: true },
				{ key: 'balance', value: '>1000', neg: false, range: { min: 100001, max: null } },
				{ key: 'transactions', value: '10..', neg: false, range: { min: 10, max: null } }
			],
			errors: []
		});
	});
	test('bad values and other modes\' filters are errors', () => {
		expect(modeFilters('orgs', 'is:sleepy').errors).toEqual(['is: takes frozen, unlisted, private or demo']);
		expect(modeFilters('orgs', 'is:private').errors).toEqual([]);
		// Transactions take it too: transfers with private organizations.
		expect(parseQuery('is:private').errors).toEqual([]);
		expect(modeFilters('orgs', 'status:active org:hq').errors).toEqual([
			'status: only works when searching transactions, cards, card grants or records',
			'org: only works when searching transactions, users, records or activity'
		]);
		expect(modeFilters('cards', 'status:frozen type:virtual').errors).toEqual([]);
		expect(modeFilters('cards', 'status:expired').errors).toEqual(['status: takes active, frozen, canceled or inactive']);
		expect(modeFilters('grants', 'status:expired amount:<50').filters.length).toBe(2);
		expect(modeFilters('users', 'sam org:hq').filters).toEqual([{ key: 'org', value: 'hq', neg: false }]);
		expect(modeFilters('users', 'is:frozen').errors).toEqual(['is: only works when searching transactions or organizations']);
		expect(modeFilters('orgs', 'raised:lots').errors).toEqual(["raised:lots isn't a valid amount (try raised:>1000 or raised:10..100)"]);
	});
	test('records take record types and any status', () => {
		expect(modeFilters('records', 'acme type:check status:"pending void" -org:hq amount:>50 after:2026-11')).toEqual({
			text: 'acme',
			filters: [
				{ key: 'type', value: 'check', neg: false },
				{ key: 'status', value: 'pending void', neg: false, exact: true },
				{ key: 'org', value: 'hq', neg: true },
				{ key: 'amount', value: '>50', neg: false, range: { min: 5001, max: null } },
				{ key: 'after', value: '2026-11', neg: false, dates: { start: '2026-11-01', end: '2026-11-30' } }
			],
			errors: []
		});
		expect(modeFilters('records', 'type:virtual').errors).toEqual([
			'type: takes ach_transfer, wire_transfer, wise_transfer, paypal_transfer, check, check_deposit, transfer, invoice, payment or reimbursed_expense'
		]);
		expect(modeFilters('records', 'kind:comments').errors).toEqual(['kind: only works when searching activity']);
	});
	test('activity takes kinds, people and dates', () => {
		expect(modeFilters('activity', 'user:"acme labs" kind:comments on:2026-02').filters).toEqual([
			{ key: 'user', value: 'acme labs', neg: false, exact: true },
			{ key: 'kind', value: 'comments', neg: false },
			{ key: 'on', value: '2026-02', neg: false, dates: { start: '2026-02-01', end: '2026-02-28' } }
		]);
		expect(modeFilters('activity', 'kind:sleepy').errors).toEqual(['kind: takes card, money, reimbursements, comments, team or orgs']);
		expect(modeFilters('activity', 'on:2026-13').errors).toEqual(["on:2026-13 isn't a date (use YYYY-MM-DD, YYYY-MM or YYYY)"]);
		expect(modeFilters('activity', 'type:check').errors).toEqual([
			'type: only works when searching transactions, cards or records'
		]);
	});
	test('transaction searches point at the right mode', () => {
		expect(parseQuery('is:frozen').errors).toEqual(['is:frozen only works when searching organizations']);
		expect(parseQuery('balance:>5').errors).toEqual(['balance: only works when searching organizations']);
		expect(parseQuery('nope:thing').terms).toEqual([{ text: 'nope:thing', neg: false }]);
	});
});

describe('ranges', () => {
	test('balances can be negative', () => {
		expect(parseBalance('<0')).toEqual({ min: null, max: -1 });
		expect(parseBalance('-50..50')).toEqual({ min: -5000, max: 5000 });
	});
	test('counts are whole numbers', () => {
		expect(parseCount('>100')).toEqual({ min: 101, max: null });
		expect(parseCount('1,000')).toEqual({ min: 1000, max: 1000 });
		expect(parseCount('1.5')).toBeNull();
	});
});

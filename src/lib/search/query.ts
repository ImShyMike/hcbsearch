// Parses the search box: free text plus `key:value` filters.
//
//   uber user:"zach latta" org:hq amount:>50 after:2026-11-01 -type:transfer

export const FILTER_KEYS = [
	'memo',
	'merchant',
	'sponsor',
	'user',
	'to',
	'from',
	'org',
	'type',
	'amount',
	'is',
	'has',
	'tag',
	'category',
	'grant',
	'grant-status',
	'card',
	'after',
	'before',
	'on'
] as const;

export type FilterKey = (typeof FILTER_KEYS)[number];

export interface Term {
	text: string;
	neg: boolean;
}

export interface Filter {
	key: FilterKey;
	value: string;
	neg: boolean;
}

export interface ParsedQuery {
	terms: Term[];
	filters: Filter[];
	errors: string[];
}

const isFilterKey = (k: string): k is FilterKey => (FILTER_KEYS as readonly string[]).includes(k);

/** Splits on whitespace, keeping "quoted runs" (also after `key:`) together. */
export function tokenize(input: string): string[] {
	const tokens: string[] = [];
	let cur = '';
	let quoted = false;
	let hadQuote = false;
	for (const ch of input) {
		if (ch === '"') {
			quoted = !quoted;
			hadQuote = true;
			cur += ch;
		} else if (!quoted && /\s/.test(ch)) {
			if (cur) tokens.push(cur);
			cur = '';
			hadQuote = false;
		} else {
			cur += ch;
		}
	}
	if (cur || hadQuote) tokens.push(cur);
	return tokens;
}

const unquote = (s: string) => s.replace(/"/g, '').trim();

export function parseQuery(input: string): ParsedQuery {
	const out: ParsedQuery = { terms: [], filters: [], errors: [] };
	for (let token of tokenize(input)) {
		let neg = false;
		if (token.length > 1 && token.startsWith('-')) {
			neg = true;
			token = token.slice(1);
		}
		const m = /^([a-z][a-z-]*):(.*)$/i.exec(token);
		if (m && isFilterKey(m[1].toLowerCase())) {
			const key = m[1].toLowerCase() as FilterKey;
			const value = unquote(m[2]);
			if (!value) {
				out.errors.push(`${key}: needs a value`);
				continue;
			}
			const err = validate(key, value);
			if (err) out.errors.push(err);
			else out.filters.push({ key, value, neg });
			continue;
		}
		const text = unquote(token);
		if (text) out.terms.push({ text, neg });
	}
	return out;
}

export const IS_VALUES = ['pending', 'settled', 'income', 'expense', 'anonymous', 'deleted', 'feed', 'canceled', 'missing-receipt', 'recurring'];
/** First word of HCB's card grant status: "Converted to reimbursement" is `converted`. */
export const GRANT_STATUSES = ['active', 'invited', 'returned', 'expired', 'converted', 'frozen', 'fraudulent'];
const HAS_VALUES = ['receipt', 'receipts', 'comment', 'comments', 'tag', 'tags'];

function validate(key: FilterKey, value: string): string | null {
	switch (key) {
		case 'amount':
			return parseAmount(value) ? null : `amount:${value} isn't a valid amount (try amount:50, amount:>50 or amount:10..100)`;
		case 'after':
		case 'before':
		case 'on':
			return parseDateRange(value) ? null : `${key}:${value} isn't a date (use YYYY-MM-DD, YYYY-MM or YYYY)`;
		case 'is':
			return IS_VALUES.includes(value.toLowerCase()) ? null : `is: takes ${IS_VALUES.join(', ')}`;
		case 'grant-status':
			return GRANT_STATUSES.includes(value.toLowerCase()) ? null : `grant-status: takes ${GRANT_STATUSES.join(', ')}`;
		case 'has':
			return HAS_VALUES.includes(value.toLowerCase()) ? null : 'has: takes receipt, comments or tag';
		default:
			return null;
	}
}

export interface AmountRange {
	/** Inclusive bounds on the absolute amount, in cents. */
	min: number | null;
	max: number | null;
}

function dollarsToCents(s: string): number | null {
	const clean = s.replace(/[$,\s]/g, '');
	if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
	return Math.round(Number(clean) * 100);
}

export function parseAmount(value: string): AmountRange | null {
	const v = value.trim();
	const range = /^(.*?)\.\.(.*)$/.exec(v);
	if (range) {
		const min = range[1] ? dollarsToCents(range[1]) : null;
		const max = range[2] ? dollarsToCents(range[2]) : null;
		if ((range[1] && min === null) || (range[2] && max === null) || (min === null && max === null)) return null;
		if (min !== null && max !== null && min > max) return null;
		return { min, max };
	}
	const cmp = /^(>=|<=|>|<)(.*)$/.exec(v);
	if (cmp) {
		const n = dollarsToCents(cmp[2]);
		if (n === null) return null;
		switch (cmp[1]) {
			case '>':
				return { min: n + 1, max: null };
			case '>=':
				return { min: n, max: null };
			case '<':
				return { min: null, max: n - 1 };
			default:
				return { min: null, max: n };
		}
	}
	const n = dollarsToCents(v);
	return n === null ? null : { min: n, max: n };
}

export interface DateRange {
	/** Inclusive, YYYY-MM-DD. */
	start: string;
	end: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function parseDateRange(value: string): DateRange | null {
	const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(value.trim());
	if (!m) return null;
	const y = Number(m[1]);
	if (!m[2]) return { start: `${y}-01-01`, end: `${y}-12-31` };
	const mo = Number(m[2]);
	if (mo < 1 || mo > 12) return null;
	const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
	if (!m[3]) return { start: `${y}-${pad(mo)}-01`, end: `${y}-${pad(mo)}-${pad(lastDay)}` };
	const d = Number(m[3]);
	if (d < 1 || d > lastDay) return null;
	const day = `${y}-${pad(mo)}-${pad(d)}`;
	return { start: day, end: day };
}

/** How many days the query's date filters leave, or null when they don't limit dates. */
export function dateSpanDays(q: string): number | null {
	let start: string | null = null;
	let end: string | null = null;
	for (const f of parseQuery(q).filters) {
		if (f.neg || (f.key !== 'on' && f.key !== 'after' && f.key !== 'before')) continue;
		const r = parseDateRange(f.value);
		if (!r) continue;
		if (f.key !== 'before' && (!start || r.start > start)) start = r.start;
		if (f.key !== 'after' && (!end || r.end < end)) end = r.end;
	}
	if (!start || !end) return null;
	return Math.max(0, (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1);
}

/** Pulls category: and country: out of an org search, leaving the words to match on names. */
export function orgFilters(q: string) {
	const filters: { key: 'category' | 'country'; value: string }[] = [];
	const text = q
		.replace(/(?:^|\s)(category|country):(?:"([^"]*)"|(\S+))/gi, (_, key: string, quoted?: string, bare?: string) => {
			filters.push({ key: key.toLowerCase() as 'category' | 'country', value: (quoted ?? bare ?? '').trim() });
			return ' ';
		})
		.replace(/\s+/g, ' ')
		.trim();
	return { text, filters };
}

/** Quotes a filter value if it needs it, for building query strings. */
export function filterToken(key: FilterKey, value: string): string {
	return `${key}:${/[\s"]/.test(value) ? `"${value.replace(/"/g, '')}"` : value}`;
}

/** Adds a filter to a query string unless the exact token is already there. */
export function addFilter(q: string, key: FilterKey, value: string): string {
	const token = filterToken(key, value);
	if (tokenize(q).includes(token)) return q;
	return q.trim() ? `${q.trim()} ${token}` : token;
}

/** The query with one token taken out, for "remove this filter" links. */
export function withoutToken(q: string, token: string): string {
	const tokens = tokenize(q);
	const i = tokens.indexOf(token);
	if (i === -1) return q;
	tokens.splice(i, 1);
	return tokens.join(' ');
}

/** The filters in a query, each with the exact token that wrote it. */
export function filterTokens(q: string): { token: string; filter: Filter }[] {
	return tokenize(q).flatMap((token) => {
		const f = parseQuery(token).filters[0];
		return f ? [{ token, filter: f }] : [];
	});
}

/** True for plain words with no filters, like "macondo" or "zach latta". */
export function isPlainText(q: string): boolean {
	const p = parseQuery(q);
	return p.terms.length > 0 && p.filters.length === 0 && p.errors.length === 0 && p.terms.every((t) => !t.neg);
}

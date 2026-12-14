// Parses the search box: free text plus `key:value` filters.
//
//   uber user:"zach latta" org:hq amount:>50 after:2026-11-01 -type:transfer
import { SEARCH_MODES, type SearchMode } from './modes';
import { ACTIVITY_GROUPS } from '../activity';

export const FILTER_KEYS = [
	'memo',
	'merchant',
	'sponsor',
	'user',
	'to',
	'from',
	'org',
	'type',
	'status',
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
	/** The value was in quotes: for names, that means the whole name rather than part of it. */
	exact?: boolean;
}

/** Filters on names, where from:"acme" means exactly Acme and from:acme also finds Acme Labs. */
export const EXACT_KEYS: FilterKey[] = ['user', 'to', 'from', 'tag'];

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

/** HCB writes statuses as in_transit; status:in-transit and status:"in transit" match too. */
export const statusKey = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, '_');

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
			else out.filters.push(m[2].startsWith('"') && EXACT_KEYS.includes(key) ? { key, value, neg, exact: true } : { key, value, neg });
			continue;
		}
		// Filters for organizations, cards or card grants, typed into a transaction search.
		if (m && modesFor(m[1].toLowerCase()).length) {
			out.errors.push(wrongMode(m[1].toLowerCase()));
			continue;
		}
		const text = unquote(token);
		if (text) out.terms.push({ text, neg });
	}
	return out;
}

export const IS_VALUES = ['pending', 'settled', 'income', 'expense', 'anonymous', 'deleted', 'feed', 'grant-spending', 'canceled', 'missing-receipt', 'recurring', 'never-settled', 'private'];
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
			if (IS_VALUES.includes(value.toLowerCase())) return null;
			if (ORG_IS.includes(value.toLowerCase())) return `is:${value.toLowerCase()} only works when searching organizations`;
			return `is: takes ${IS_VALUES.join(', ')}`;
		case 'grant-status':
			return GRANT_STATUSES.includes(value.toLowerCase()) ? null : `grant-status: takes ${GRANT_STATUSES.join(', ')}`;
		case 'status':
			return /^[a-z][a-z _-]*$/i.test(value) ? null : `status:${value} isn't a status (try status:returned)`;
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
	return parseRange(value, dollarsToCents);
}

/** `50`, `>50`, `<=50` or `10..100`, with `num` reading each number. */
function parseRange(value: string, num: (s: string) => number | null): AmountRange | null {
	const v = value.trim();
	const range = /^(.*?)\.\.(.*)$/.exec(v);
	if (range) {
		const min = range[1] ? num(range[1]) : null;
		const max = range[2] ? num(range[2]) : null;
		if ((range[1] && min === null) || (range[2] && max === null) || (min === null && max === null)) return null;
		if (min !== null && max !== null && min > max) return null;
		return { min, max };
	}
	const cmp = /^(>=|<=|>|<)(.*)$/.exec(v);
	if (cmp) {
		const n = num(cmp[2]);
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
	const n = num(v);
	return n === null ? null : { min: n, max: n };
}

/** A balance, which can be below zero. */
export const parseBalance = (value: string) =>
	parseRange(value, (s) => {
		const n = dollarsToCents(s.replace(/^-/, ''));
		return n !== null && s.startsWith('-') ? -n : n;
	});

/** A count, like a number of transactions. */
export const parseCount = (value: string) => parseRange(value, (s) => (/^\d+$/.test(s.replace(/,/g, '')) ? Number(s.replace(/,/g, '')) : null));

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

/** The filters each of the other search modes takes. */
export const MODE_FILTERS = {
	orgs: ['is', 'category', 'country', 'continent', 'parent', 'creator', 'balance', 'raised', 'transactions'],
	users: ['org'],
	cards: ['status', 'type'],
	grants: ['status', 'amount'],
	records: ['org', 'user', 'type', 'status', 'amount', 'after', 'before', 'on'],
	activity: ['org', 'user', 'kind', 'after', 'before', 'on']
} as const satisfies Record<Exclude<SearchMode, 'transactions'>, readonly string[]>;

export type OtherMode = keyof typeof MODE_FILTERS;
export type ModeFilterKey = (typeof MODE_FILTERS)[OtherMode][number];

export interface ModeFilter {
	key: ModeFilterKey;
	value: string;
	neg: boolean;
	/** The value was in quotes: for user:, the whole name. */
	exact?: boolean;
	/** For balance:, raised:, transactions: and amount:. */
	range?: AmountRange;
	/** For after:, before: and on:. */
	dates?: DateRange;
}

export const ORG_IS = ['frozen', 'unlisted', 'private', 'demo'];
export const CARD_STATUSES = ['active', 'frozen', 'canceled', 'inactive'];
export const CARD_TYPES = ['virtual', 'physical'];
/** What a record is, by the same names as transaction types. */
export const RECORD_TYPES = [
	'ach_transfer',
	'wire_transfer',
	'wise_transfer',
	'paypal_transfer',
	'check',
	'check_deposit',
	'transfer',
	'invoice',
	'payment',
	'reimbursed_expense'
];
export const ACTIVITY_KINDS = Object.keys(ACTIVITY_GROUPS);

const oneOf = (key: string, values: string[]) => `${key}: takes ${values.slice(0, -1).join(', ')} or ${values.at(-1)}`;

function checkModeFilter(mode: OtherMode, f: ModeFilter): string | null {
	const v = f.value.toLowerCase();
	switch (f.key) {
		case 'is':
			return ORG_IS.includes(v) ? null : oneOf('is', ORG_IS);
		case 'status':
			// Records keep whatever status HCB gave them, so any word goes there.
			if (mode === 'cards') return CARD_STATUSES.includes(v) ? null : oneOf('status', CARD_STATUSES);
			if (mode === 'grants') return GRANT_STATUSES.includes(v) ? null : oneOf('status', GRANT_STATUSES);
			return null;
		case 'type':
			if (mode === 'records') return RECORD_TYPES.includes(v) ? null : oneOf('type', RECORD_TYPES);
			return CARD_TYPES.includes(v) ? null : oneOf('type', CARD_TYPES);
		case 'kind':
			return ACTIVITY_KINDS.includes(v) ? null : oneOf('kind', ACTIVITY_KINDS);
		case 'after':
		case 'before':
		case 'on': {
			const dates = parseDateRange(f.value);
			if (!dates) return `${f.key}:${f.value} isn't a date (use YYYY-MM-DD, YYYY-MM or YYYY)`;
			f.dates = dates;
			return null;
		}
		case 'balance':
		case 'raised':
		case 'amount': {
			const range = f.key === 'balance' ? parseBalance(f.value) : parseAmount(f.value);
			if (!range) return `${f.key}:${f.value} isn't a valid amount (try ${f.key}:>1000 or ${f.key}:10..100)`;
			f.range = range;
			return null;
		}
		case 'transactions': {
			const range = parseCount(f.value);
			if (!range) return `transactions:${f.value} isn't a number (try transactions:>100)`;
			f.range = range;
			return null;
		}
		default:
			return null;
	}
}

/** The modes, transactions included, that take a filter key. */
export function modesFor(key: string): SearchMode[] {
	const modes: SearchMode[] = isFilterKey(key) ? ['transactions'] : [];
	for (const [mode, keys] of Object.entries(MODE_FILTERS)) if ((keys as readonly string[]).includes(key)) modes.push(mode as OtherMode);
	return modes;
}

const modeList = (modes: SearchMode[]) => {
	const names = modes.map((m) => SEARCH_MODES[m].label.toLowerCase());
	return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
};

/** Error text for a filter used in a mode that doesn't take it. */
export const wrongMode = (key: string) => `${key}: only works when searching ${modeList(modesFor(key))}`;

/**
 * Splits a search in one of the other modes into the words to match on names and its filters.
 * A filter another mode takes is an error; any other `word:thing` is just words.
 */
export function modeFilters(mode: OtherMode, q: string) {
	const words: string[] = [];
	const filters: ModeFilter[] = [];
	const errors: string[] = [];
	const allowed: readonly string[] = MODE_FILTERS[mode];
	for (const token of tokenize(q)) {
		const neg = token.length > 1 && token.startsWith('-');
		const m = /^([a-z][a-z-]*):(.*)$/i.exec(neg ? token.slice(1) : token);
		const key = m?.[1].toLowerCase() ?? '';
		if (!m || !modesFor(key).length) {
			const text = unquote(token);
			if (text) words.push(text);
			continue;
		}
		if (!allowed.includes(key)) {
			errors.push(wrongMode(key));
			continue;
		}
		const value = unquote(m[2]);
		if (!value) {
			errors.push(`${key}: needs a value`);
			continue;
		}
		const f: ModeFilter = { key: key as ModeFilterKey, value, neg };
		if (m[2].startsWith('"')) f.exact = true;
		const err = checkModeFilter(mode, f);
		if (err) errors.push(err);
		else filters.push(f);
	}
	return { text: words.join(' '), filters, errors };
}

/** Quotes a filter value if it needs it, for building query strings. Names are always quoted, so they match whole. */
export function filterToken(key: FilterKey, value: string): string {
	const quote = /[\s"]/.test(value) || (EXACT_KEYS.includes(key) && !/^usr_/.test(value));
	return `${key}:${quote ? `"${value.replace(/"/g, '')}"` : value}`;
}

/**
 * The search behind one kind in a money flow chart. The charts count card spending from the ledger, and card grant
 * spending (only in HCB's activity feed) as its own kind, so neither search may pull in the other's rows.
 */
export function flowQuery(type: string, side: 'in' | 'out'): string {
	const way = `is:${side === 'in' ? 'income' : 'expense'}`;
	if (type === 'grant_card') return `is:grant-spending ${way}`;
	if (type === 'card_charge') return `${filterToken('type', type)} ${way} -is:feed`;
	return `${filterToken('type', type)} ${way}`;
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

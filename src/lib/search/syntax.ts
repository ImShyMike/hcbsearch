// Every filter the search box takes, per search mode: the syntax help table and the box's
// suggestions both read this, so they can't disagree.
import { GRANT_STATUSES, IS_VALUES, ORG_IS, CARD_STATUSES, CARD_TYPES, RECORD_TYPES, tokenize } from './query';
import { ACTIVITY_GROUPS, type ActivityGroup } from '../activity';
import { SEARCH_MODES, type SearchMode } from './modes';

export interface FilterValue {
	value: string;
	hint?: string;
}

export interface FilterSpec {
	key: string;
	/** What the help table shows in its first column. */
	example: string;
	/** One short line: what the filter matches. */
	hint: string;
	/** Values to pick from, when there's a fixed set. */
	values?: FilterValue[];
	/** Values to start from, for filters that take any amount or date. */
	examples?: string[];
}

export const TXN_TYPES = [
	'card_charge',
	'donation',
	'transfer',
	'invoice',
	'reimbursed_expense',
	'card_grant',
	'ach_transfer',
	'check',
	'check_deposit',
	'wire_transfer',
	'wise_transfer',
	'paypal_transfer',
	'hcb_fee',
	'bank_account_transaction'
];

// The ones worth searching for; any other status HCB sends works too.
const TXN_STATUSES = ['pending', 'in_transit', 'submitted', 'failed', 'returned', 'refunded', 'reversed', 'voided'];

const IS_HINTS: Record<string, string> = {
	pending: "Hasn't settled yet",
	settled: 'Settled',
	income: 'Money in',
	expense: 'Money out',
	anonymous: 'Anonymous donations',
	deleted: 'Removed by HCB, hidden otherwise',
	'never-settled': 'Card charges that never settled, hidden otherwise',
	feed: "Only in HCB's activity feed, mostly card grants",
	'grant-spending': 'Spending from card grants',
	canceled: 'Canceled card grants and their returns',
	'missing-receipt': 'Needs a receipt and has none',
	recurring: 'Monthly donations',
	private: 'Transfers with organizations that have transparency mode off'
};

const ORG_IS_HINTS: Record<string, string> = {
	frozen: 'Funds frozen by HCB',
	unlisted: "Public but not in HCB's directory",
	private: 'Transparency mode off, known only from transfers',
	demo: "Demo accounts HCB hasn't set up yet, hidden otherwise"
};

const plain = (values: readonly string[]): FilterValue[] => values.map((value) => ({ value }));

// in: comes first: it picks what the rest of the search is about.
/** The `in:` values and the modes they switch to. Plurals and short names both work. */
const IN_ALIASES: Record<string, SearchMode> = {
	transactions: 'transactions',
	transaction: 'transactions',
	txns: 'transactions',
	orgs: 'orgs',
	org: 'orgs',
	organizations: 'orgs',
	organization: 'orgs',
	users: 'users',
	user: 'users',
	people: 'users',
	cards: 'cards',
	card: 'cards',
	grants: 'grants',
	grant: 'grants',
	records: 'records',
	record: 'records',
	activity: 'activity',
	activities: 'activity',
	events: 'activity'
};

const IN_FILTER: FilterSpec = {
	key: 'in',
	example: 'in:orgs',
	hint: 'What to search: transactions, orgs, users, cards, grants, records or activity',
	values: (Object.keys(SEARCH_MODES) as SearchMode[]).map((m) => ({ value: m, hint: SEARCH_MODES[m].label }))
};

const GRANT_STATUS_VALUES = plain(GRANT_STATUSES);

const DAYS = ['2026-11-01', '2026-11', '2026'];
const DATE_FILTERS = {
	after: { key: 'after', example: 'after:2026-11-01', hint: 'On or after a day, month or year', examples: DAYS },
	before: { key: 'before', example: 'before:2026', hint: 'On or before a day, month or year', examples: DAYS },
	on: { key: 'on', example: 'on:2026-11', hint: 'On a day, month or year', examples: DAYS }
} satisfies Record<string, FilterSpec>;

export const FILTERS: Record<SearchMode, FilterSpec[]> = {
	transactions: [
		IN_FILTER,
		{ key: 'memo', example: 'memo:uber', hint: 'Memo only' },
		{ key: 'merchant', example: 'merchant:jlcpcb', hint: 'Card transactions at a merchant, however its name is spelled' },
		{ key: 'org', example: 'org:hq', hint: 'Organization slug, name or org_ ID' },
		{ key: 'user', example: 'user:"zach latta"', hint: 'User name or usr_ ID. In quotes, the whole name' },
		{ key: 'to', example: 'to:airtable', hint: 'Who a payment or card grant went to. In quotes, the whole name' },
		{ key: 'from', example: 'from:acme', hint: 'Donor, sponsor or sending organization. In quotes, the whole name' },
		{ key: 'sponsor', example: 'sponsor:"jane street"', hint: 'Paid invoices from a sponsor, by its exact name' },
		{
			key: 'type',
			example: 'type:donation',
			hint: 'card_charge, transfer, donation, invoice, ach_transfer, card_grant and more',
			values: plain(TXN_TYPES)
		},
		{
			key: 'status',
			example: 'status:returned',
			hint: "HCB's status for the transfer, deposit or donation, like failed, returned or refunded",
			values: plain(TXN_STATUSES)
		},
		{ key: 'amount', example: 'amount:>50', hint: 'Dollars, ignoring sign: 50, >50, <50 or 10..100', examples: ['>50', '<10', '10..100'] },
		DATE_FILTERS.after,
		DATE_FILTERS.before,
		DATE_FILTERS.on,
		{
			key: 'is',
			example: 'is:pending',
			hint: IS_VALUES.join(', '),
			values: IS_VALUES.map((value) => ({ value, hint: IS_HINTS[value] }))
		},
		{ key: 'has', example: 'has:receipt', hint: 'receipt, comments or tag', values: plain(['receipt', 'comments', 'tag']) },
		{ key: 'tag', example: 'tag:food', hint: "A tag, from HCB's CSV export (small orgs only). In quotes, the whole tag" },
		{ key: 'category', example: 'category:shipping-postage', hint: "A category, from HCB's CSV export (small orgs only)" },
		{ key: 'card', example: 'card:crd_0Xh1rE', hint: 'Transactions on one card' },
		{ key: 'grant', example: 'grant:3OIn1m', hint: "A card grant's spending, by the ID in its HCB link" },
		{ key: 'grant-status', example: 'grant-status:active', hint: 'Spending of card grants with a status', values: GRANT_STATUS_VALUES }
	],
	orgs: [
		IN_FILTER,
		{
			key: 'is',
			example: 'is:frozen',
			hint: "frozen, unlisted (public but not in HCB's directory) or private (transparency mode off)",
			values: ORG_IS.map((value) => ({ value, hint: ORG_IS_HINTS[value] }))
		},
		{
			key: 'category',
			example: 'category:robotics_team',
			hint: 'nonprofit, robotics_team, hack_club_hq, hackathon, hack_club, climate or none',
			values: plain(['nonprofit', 'robotics_team', 'hack_club_hq', 'hackathon', 'hack_club', 'climate', 'none'])
		},
		{ key: 'country', example: 'country:"United States"', hint: 'Country, or none' },
		{
			key: 'continent',
			example: 'continent:europe',
			hint: 'Continent, or none',
			values: plain(['North America', 'Europe', 'Asia', 'Africa', 'Oceania', 'South America', 'none'])
		},
		{ key: 'parent', example: 'parent:ysws', hint: "Sub-orgs of an organization, by its slug or name. none for ones that aren't a sub-org" },
		{ key: 'creator', example: 'creator:"alex ren"', hint: 'Who made it, by name or usr_ ID. In quotes, the whole name' },
		{ key: 'balance', example: 'balance:>1000', hint: 'Balance in dollars', examples: ['>1000', '<100', '100..1000'] },
		{ key: 'raised', example: 'raised:10000..', hint: 'Total raised in dollars', examples: ['>10000', '1000..10000'] },
		{ key: 'transactions', example: 'transactions:<10', hint: 'Number of transactions', examples: ['>100', '<10'] }
	],
	users: [IN_FILTER, { key: 'org', example: 'org:hq', hint: "On an organization's team or with transactions there" }],
	cards: [
		IN_FILTER,
		{ key: 'status', example: 'status:active', hint: CARD_STATUSES.join(', '), values: plain(CARD_STATUSES) },
		{ key: 'type', example: 'type:physical', hint: CARD_TYPES.join(' or '), values: plain(CARD_TYPES) }
	],
	grants: [
		IN_FILTER,
		{ key: 'status', example: 'status:active', hint: GRANT_STATUSES.join(', '), values: GRANT_STATUS_VALUES },
		{ key: 'amount', example: 'amount:>100', hint: 'Amount given, in dollars', examples: ['>100', '10..50'] }
	],
	records: [
		IN_FILTER,
		{ key: 'org', example: 'org:hq', hint: 'Organization slug, name or org_ ID' },
		{ key: 'user', example: 'user:"acme"', hint: 'Who sent it, by name or usr_ ID. In quotes, the whole name' },
		{ key: 'type', example: 'type:check', hint: 'ach_transfer, check, wire_transfer, invoice and more', values: plain(RECORD_TYPES) },
		{
			key: 'status',
			example: 'status:rejected',
			hint: "HCB's status, like rejected, canceled, returned or open",
			values: plain(['rejected', 'canceled', 'failed', 'returned', 'stopped', 'open', 'void'])
		},
		{ key: 'amount', example: 'amount:>50', hint: 'Dollars: 50, >50, <50 or 10..100', examples: ['>50', '<10', '10..100'] },
		DATE_FILTERS.after,
		DATE_FILTERS.before,
		DATE_FILTERS.on
	],
	activity: [
		IN_FILTER,
		{ key: 'org', example: 'org:hq', hint: 'Organization slug, name or org_ ID' },
		{ key: 'user', example: 'user:"acme"', hint: 'Who did it, by name or usr_ ID. In quotes, the whole name' },
		{
			key: 'kind',
			example: 'kind:comments',
			hint: 'What happened: card, money, reimbursements, comments, team or orgs',
			values: (Object.keys(ACTIVITY_GROUPS) as ActivityGroup[]).map((value) => ({ value, hint: ACTIVITY_GROUPS[value].label }))
		},
		DATE_FILTERS.after,
		DATE_FILTERS.before,
		DATE_FILTERS.on
	]
};

/**
 * An `in:` filter in a search: the mode it picks and the search without it.
 * Null when there's none, or its value isn't a mode.
 */
export function inMode(q: string): { mode: SearchMode; q: string } | null {
	const tokens = tokenize(q);
	const i = tokens.findIndex((t) => /^in:/i.test(t) && IN_ALIASES[t.slice(3).toLowerCase()]);
	if (i === -1) return null;
	const mode = IN_ALIASES[tokens[i].slice(3).toLowerCase()];
	tokens.splice(i, 1);
	return { mode, q: tokens.join(' ') };
}

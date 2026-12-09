// Parsers for the few HCB HTML pages we read: an org's payments list, its card
// grant list and a grant's spending page. Each checks the table's headers first,
// so a template change throws instead of looking like an empty page.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s: string): string {
	return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
		if (e[0] === '#') {
			const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
			return Number.isFinite(code) ? String.fromCodePoint(code) : m;
		}
		return ENTITIES[e.toLowerCase()] ?? m;
	});
}

/** Visible text of an HTML fragment, whitespace collapsed. */
export function cellText(html: string): string {
	const text = html
		.replace(/<svg[\s\S]*?<\/svg>/gi, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return decodeEntities(text);
}

/** "-$4,000.00" → -400000. Null when there's no dollar amount. */
export function parseMoney(text: string): number | null {
	const m = /(-)?\$([\d,]+)\.(\d{2})/.exec(text);
	if (!m) return null;
	const cents = Number(m[2].replace(/,/g, '')) * 100 + Number(m[3]);
	return m[1] ? -cents : cents;
}

const attr = (html: string, name: string) => {
	const m = new RegExp(`${name}="([^"]*)"`).exec(html);
	return m ? decodeEntities(m[1]) : null;
};

export class TemplateError extends Error {
	/** The page that didn't parse, filled in by whoever fetched it. */
	url?: string;
}

export interface Row {
	html: string;
	cells: string[];
}

/**
 * Rows of the page's table whose headers are `expected` (blank headers
 * included). An empty list when the page has no table (HCB's "No ... yet"),
 * and a TemplateError when a table is there but its headers changed.
 */
export function tableRows(html: string, expected: string[]): Row[] {
	const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
	if (!tables.length) return [];
	for (const table of tables) {
		const head = /<thead[\s\S]*?<\/thead>/i.exec(table)?.[0] ?? '';
		const headers = [...head.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => cellText(m[1].replace(/<%#[\s\S]*?%>/g, '')));
		if (headers.join('|') !== expected.join('|')) continue;
		const body = /<tbody[\s\S]*?<\/tbody>/i.exec(table)?.[0] ?? '';
		return [...body.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)].map((m) => ({
			html: m[0],
			cells: [...m[0].matchAll(/<td[^>]*>[\s\S]*?<\/td>/gi)].map((c) => c[0])
		}));
	}
	throw new TemplateError(`no table with headers ${expected.join(', ')}`);
}

// ---------------------------------------------------------------- payments

const PAYMENT_KINDS: Record<string, string> = {
	'Mailed check': 'check',
	'ACH transfer': 'ach',
	'PayPal transfer': 'paypal',
	'International wire': 'wire',
	'Wise transfer': 'wise',
	Payment: 'payment',
	'HCB transfer': 'hcb_transfer'
};

export interface PaymentRow {
	kind: string;
	status: string | null;
	created_at: string;
	name: string | null;
	purpose: string | null;
	/** What left the org, as a positive number. */
	amount_cents: number;
}

/** One page of /:slug/transfers or /:slug/payments. */
export function paymentRows(html: string): PaymentRow[] {
	return tableRows(html, ['', 'Status', 'Date', 'To', 'For', 'Amount']).map(({ cells }) => {
		const label = attr(cells[0], 'aria-label') ?? '';
		const kind = PAYMENT_KINDS[label];
		const created = attr(cells[2], 'datetime');
		const amount = parseMoney(cellText(cells[5]));
		if (!kind || !created || amount === null || cells.length !== 6) throw new TemplateError(`unexpected payment row: ${label}`);
		return {
			kind,
			status: cellText(cells[1]) || null,
			created_at: created,
			// The cell's text is who it went to. Its title is the purpose on some kinds (payments, HCB transfers).
			name: cellText(cells[3]) || null,
			purpose: cellText(cells[4]) || null,
			amount_cents: Math.abs(amount)
		};
	});
}

// ---------------------------------------------------------------- card grants

export interface CardGrantRow {
	id: string;
	status: string | null;
	created_at: string;
	recipient: string | null;
	purpose: string | null;
	amount_cents: number;
	balance_cents: number;
	/** The recipient's avatar URL, '' when there's none. */
	recipient_photo: string;
}

/** One page of /:slug/card_grants/card_overview (a turbo frame). */
export function cardGrantRows(html: string): CardGrantRow[] {
	return tableRows(html, ['Status', 'Date', 'To', 'For', 'Amount', 'Balance', '']).map(({ cells }) => {
		const id = /href="\/grants\/([A-Za-z0-9]+)\/spending"/.exec(cells[3])?.[1];
		const created = attr(cells[1], 'datetime');
		const amount = parseMoney(cellText(cells[4]));
		const balance = parseMoney(cellText(cells[5]));
		if (!id || !created || amount === null || balance === null) throw new TemplateError('unexpected card grant row');
		const name = /class="mention__name">([\s\S]*?)<\/span>/.exec(cells[2])?.[1];
		const photo = /<img[^>]*\ssrc="([^"]*)"/.exec(cells[2])?.[1];
		return {
			id,
			status: cellText(cells[0]) || null,
			created_at: created,
			recipient: name ? cellText(name) || null : null,
			purpose: cellText(cells[3]) || null,
			amount_cents: amount,
			balance_cents: balance,
			recipient_photo: photo ? decodeEntities(photo) : ''
		};
	});
}

export interface GrantItemRow {
	at: string;
	kind: string | null;
	memo: string | null;
	amount_cents: number;
	receipt_count: number;
	/** HCB shows the receipt badge in warning colors when one is required and missing. */
	receipts_missing: boolean;
	comment_count: number;
	/** The badge HCB shows on rows that haven't settled (pending, declined, reversed, ...), null when settled. */
	status: string | null;
}

/**
 * A ledger row's badges. HCB hides the receipt badge when receipts are optional
 * and there are none, and the comment badge when there are none.
 */
function badges(html: string) {
	const receipt = /<span aria-label="(\d+) receipts?" class="([^"]*)"/.exec(html);
	const comments = /<span aria-label="(\d+) comments?"/.exec(html);
	return {
		receipt_count: receipt ? Number(receipt[1]) : 0,
		receipts_missing: receipt ? /\bb--warning\b/.test(receipt[2]) : false,
		comment_count: comments ? Number(comments[1]) : 0
	};
}

// HCB's ledger statuses, shown as a badge on every row that hasn't settled. Receipt and comment
// counts are list-badges, so they don't match.
const STATUS = /<span class="badge [^"]*">\s*(Pending|Intended|Reversed|Released|Rejected|Failed|Canceled|Declined)\s*<\/span>/;

/** One page of /grants/:id/spending: the grant's own ledger. */
export function grantItemRows(html: string): GrantItemRow[] {
	return tableRows(html, ['', 'Date', 'Memo', 'Amount']).map(({ cells }) => {
		const at = attr(cells[1], 'datetime');
		const amount = parseMoney(cellText(cells[3]));
		if (!at || amount === null) throw new TemplateError('unexpected spending row');
		const memo = /<span title="([^"]*)"/.exec(cells[2])?.[1];
		return {
			at,
			kind: attr(cells[0], 'aria-label'),
			memo: memo !== undefined ? decodeEntities(memo) || null : cellText(cells[2]) || null,
			amount_cents: amount,
			...badges(cells[2]),
			status: STATUS.exec(cells[2])?.[1].toLowerCase() ?? null
		};
	});
}

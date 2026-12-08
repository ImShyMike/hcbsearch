// Atom feeds (RFC 4287) of transactions, for feed readers and Slack's /feed. A reader fetches the
// feed now and then and shows entries whose id it hasn't seen, so ids must never change.
import { createHash } from 'node:crypto';
import type { Fragment } from 'postgres';
import { sql } from './db';
import { buildWhere } from './search';
import { parseQuery } from '../search/query';
import { signedMoney, typeLabel } from '../format';

const SIZE = 50;
// Entry ids name the site's own domain rather than the address the feed was read from, so they
// stay the same whatever address serves it.
const TAG = 'tag:hcbsearch.shymike.dev,2026:';

interface Row {
	id: string;
	/** When it happened, and when it first showed up here. */
	at: Date;
	seen: Date;
	pending: boolean;
	amount_cents: number;
	memo: string | null;
	type: string | null;
	category_label: string | null;
	receipt_count: number;
	receipts_missing: boolean;
	org_slug: string;
	org_name: string;
}

/** The transactions matching q, within scope, that showed up here most recently. */
export async function feedTxns(q: string, scope: Fragment[] = []) {
	// Ledger rows only: feed copies repeat them. Newest here first rather than by HCB's date, since rows
	// can arrive days after that date and would land under ones a reader already has. Rows more than two
	// weeks old are history being filled in (a newly crawled org, say), not news.
	const where = buildWhere(parseQuery(q), [
		...scope,
		sql`t.source = 'ledger'`,
		sql`coalesce(t.date, t.first_seen_at::date) > current_date - 14`
	]);
	return sql<Row[]>`
		select t.id, coalesce(t.occurred_at, t.date::timestamptz, t.first_seen_at) as at, t.first_seen_at as seen, t.pending,
			t.amount_cents::float8 as amount_cents, t.memo, t.type, t.category_label, t.receipt_count, t.receipts_missing,
			o.slug as org_slug, o.name as org_name
		from transactions t join orgs o on o.id = t.org_id
		where ${where}
		order by t.first_seen_at desc, t.id
		limit ${SIZE}
	`;
}

// XML can't hold most control characters at all, and memos sometimes have them.
const xml = (s: string) =>
	s
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');

export interface FeedInfo {
	title: string;
	/** Where the feed itself lives, and the page it follows. */
	self: string;
	page: string;
	origin: string;
	/** Name the organization in each entry's title, for feeds across organizations. */
	withOrg: boolean;
}

export function atom(info: FeedInfo, rows: Row[]) {
	const updated = (rows[0]?.seen ?? new Date()).toISOString();
	const self = new URL(info.self);
	const entries = rows.map((r) => {
		const title = `${info.withOrg ? `${r.org_name}: ` : ''}${signedMoney(r.amount_cents)} · ${r.memo || '(no memo)'}`;
		const summary = [
			typeLabel(r.type),
			r.pending ? 'pending' : null,
			r.category_label,
			r.receipt_count ? `${r.receipt_count} ${r.receipt_count === 1 ? 'receipt' : 'receipts'}` : r.receipts_missing ? 'missing receipt' : null
		]
			.filter(Boolean)
			.join(', ');
		const at = r.at.toISOString();
		const seen = (r.seen > r.at ? r.seen : r.at).toISOString();
		return `	<entry>
		<id>${TAG}${r.id}</id>
		<title>${xml(title)}</title>
		<link rel="alternate" type="text/html" href="${xml(`${info.origin}/txn/${r.id}`)}"/>
		<published>${at}</published>
		<updated>${seen}</updated>
		<summary>${xml(summary)}</summary>
	</entry>`;
	});
	return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
	<id>${xml(TAG + self.pathname + self.search)}</id>
	<title>${xml(info.title)}</title>
	<updated>${updated}</updated>
	<author><name>HCB Search</name></author>
	<link rel="self" type="application/atom+xml" href="${xml(info.self)}"/>
	<link rel="alternate" type="text/html" href="${xml(info.page)}"/>
	<icon>${xml(`${info.origin}/icon-192.png`)}</icon>
${entries.join('\n')}
</feed>
`;
}

/** The feed as a response. Readers that already have this version get a 304. */
export function atomResponse(body: string, request: Request) {
	const etag = `"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`;
	const headers = { 'content-type': 'application/atom+xml; charset=utf-8', 'cache-control': 'public, max-age=300', etag };
	if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
	return new Response(body, { headers });
}

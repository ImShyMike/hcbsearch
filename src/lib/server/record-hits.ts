// Payments and invoices that never became a transaction, for the records search. There are a few thousand,
// and finding them means checking every record against the ledger, so the list is kept in memory and
// searched there.
import { sql } from './db.ts';
import { typeLabel } from '../format.ts';
import type { RecordRow } from './records.ts';
import type { ModeFilter } from '../search/query.ts';

export interface RecordHit extends Omit<RecordRow, 'id'> {
	/** HCB's ID. Payments from HCB's payments page have none. */
	id: string | null;
	key: string;
	purpose: string | null;
	org_id: string;
}

// These went through: without a transaction, the link to it is what's missing, not the money.
const WENT_THROUGH = ['deposited', 'settled', 'successful', 'sent', 'paid'];

// Payments page kinds, by the names records and transactions use.
const PAYMENT_KIND = sql`case p.kind when 'ach' then 'ach_transfer' when 'wire' then 'wire_transfer'
	when 'wise' then 'wise_transfer' when 'paypal' then 'paypal_transfer' else p.kind end`;

async function load(): Promise<RecordHit[]> {
	const rows = await sql<RecordHit[]>`
		select r.id as key, r.id, r.kind, r.status, r.amount_cents::float8 as amount_cents, r.happened_at, r.name,
			r.raw ->> 'memo' as purpose, null as card_type, r.user_id, r.user_name, u.photo as user_photo,
			r.org_id, o.slug as org_slug, o.name as org_name, x.slug as other_slug, x.name as other_name,
			null as txn_id, false as deleted
		from objects r
		join orgs o on o.id = r.org_id
		left join orgs x on x.id = r.other_org_id
		left join users u on u.id = r.user_id
		where r.kind not in ('card', 'donation', 'hcb_fee') and r.deleted_at is null and not o.stale
			and lower(coalesce(r.status, '')) <> all(${WENT_THROUGH})
			and not exists (select 1 from transactions t where t.org_id = r.org_id and t.id = r.txn_id)
			and not exists (select 1 from transactions t where t.org_id = r.org_id and t.linked_id = r.id)
		union all
		-- HCB's payments page, for what the API has no record of: checks, PayPal and Payments.
		-- One with a record of the same kind, amount and week is that record.
		select concat_ws(':', p.org_id, p.kind, p.created_at, p.n), null, k.kind, lower(p.status), p.amount_cents::float8,
			p.created_at, p.name, p.purpose, null, null, null, null,
			p.org_id, o.slug, o.name, null, null, null, false
		from payments p
		join orgs o on o.id = p.org_id
		cross join lateral (select ${PAYMENT_KIND} as kind) k
		where not o.stale and lower(coalesce(p.status, '')) <> all(${WENT_THROUGH})
			and not exists (select 1 from transactions t where t.id = p.txn_id and t.deleted_at is null)
			and not exists (
				select 1 from objects d where d.org_id = p.org_id and d.kind = k.kind and abs(d.amount_cents) = abs(p.amount_cents)
					and d.happened_at between p.created_at - interval '3 days' and p.created_at + interval '3 days'
			)
		order by happened_at desc nulls last, key
	`;
	return [...rows];
}

const FRESH_FOR = 10 * 60_000;
let cache: { at: number; rows: RecordHit[] } | null = null;
let loading: Promise<RecordHit[]> | null = null;

function refresh() {
	loading ??= load()
		.then((rows) => {
			cache = { at: Date.now(), rows };
			return rows;
		})
		.finally(() => {
			loading = null;
		});
	return loading;
}

/** Every record. A stale list is served while a fresh one loads, so only the very first search waits. */
export async function allRecords(): Promise<RecordHit[]> {
	if (!cache) return refresh();
	if (Date.now() - cache.at > FRESH_FOR) refresh().catch((err) => console.error('records:', err));
	return cache.rows;
}

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[\s_]+/g, ' ').trim();

/** Whether a record matches one filter. Null when the record has nothing there. */
function matches(r: RecordHit, f: ModeFilter, slugs: Set<string>): boolean | null {
	const v = f.value.toLowerCase();
	switch (f.key) {
		case 'org':
			if (v.startsWith('org_')) return r.org_id === f.value;
			// An exact slug wins; otherwise match on the org's name. Like the transaction search's org:.
			return slugs.has(v) ? r.org_slug === v : r.org_name.toLowerCase().includes(v);
		case 'user':
			if (!r.user_id) return null;
			if (v.startsWith('usr_')) return r.user_id === f.value;
			return f.exact ? norm(r.user_name) === norm(v) : (r.user_name ?? '').toLowerCase().includes(v);
		case 'type':
			return r.kind === v;
		case 'status':
			return r.status ? norm(r.status) === norm(v) : null;
		case 'amount': {
			const a = Math.abs(r.amount_cents ?? 0);
			const { min, max } = f.range!;
			return (min === null || a >= min) && (max === null || a <= max);
		}
		case 'after':
		case 'before':
		case 'on': {
			if (!r.happened_at) return null;
			const day = new Date(r.happened_at).toISOString().slice(0, 10);
			const { start, end } = f.dates!;
			return (f.key === 'before' || day >= start) && (f.key === 'after' || day <= end);
		}
		default:
			return null;
	}
}

// Repeating one of these matches any of the values, like type:check type:check_deposit.
const ANY_OF = new Set(['org', 'user', 'type', 'status']);

/** The records matching a search's words and filters, newest first. */
export async function searchRecords(text: string, filters: ModeFilter[], offset: number, limit: number) {
	const rows = await allRecords();
	const words = text.toLowerCase().split(/\s+/).filter(Boolean);
	const slugs = new Set(rows.map((r) => r.org_slug));
	const anyOf = new Map<string, ModeFilter[]>();
	const all: ModeFilter[] = [];
	for (const f of filters) {
		if (!f.neg && ANY_OF.has(f.key)) anyOf.set(f.key, [...(anyOf.get(f.key) ?? []), f]);
		else all.push(f);
	}
	const hits = rows.filter((r) => {
		const text = [r.name, r.purpose, r.org_name, r.org_slug, r.user_name, r.other_name, typeLabel(r.kind), r.status]
			.map(norm)
			.join(' ');
		if (!words.every((w) => text.includes(norm(w)))) return false;
		// A left out (-key:) filter also keeps records with nothing there.
		for (const f of all) if (f.neg ? matches(r, f, slugs) === true : matches(r, f, slugs) !== true) return false;
		for (const fs of anyOf.values()) if (!fs.some((f) => matches(r, f, slugs) === true)) return false;
		return true;
	});
	return { rows: hits.slice(offset, offset + limit), total: hits.length };
}

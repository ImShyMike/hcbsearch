// Turns HCB v3 API objects into rows for our tables.

import { merchantKey, merchantName } from '../src/lib/merchant-name';

export interface ApiUser {
	id: string;
	full_name?: string | null;
	photo?: string | null;
	admin?: boolean;
	auditor?: boolean;
}

export interface ApiOrg {
	id: string;
	name: string;
	slug: string;
	website?: string | null;
	category?: string | null;
	transparent?: boolean;
	demo_mode?: boolean;
	financially_frozen?: boolean;
	logo?: string | null;
	balances?: {
		balance_cents?: number;
		fee_balance_cents?: number;
		incoming_balance_cents?: number;
		total_raised?: number;
	};
	created_at?: string;
	users?: ApiUser[];
}

type Linked = Record<string, any> | null | undefined;

export interface ApiTransaction {
	id: string;
	amount_cents: number;
	memo: string | null;
	date: string | null;
	type: string | null;
	pending: boolean;
	receipts?: { count?: number; missing?: boolean };
	comments?: { count?: number };
	organization: { id: string };
	user?: ApiUser | null;
	tags?: { id: string; label: string }[];
	[linked: string]: unknown;
}

export interface TransactionRow {
	id: string;
	org_id: string;
	date: string | null;
	amount_cents: number;
	memo: string | null;
	type: string | null;
	pending: boolean;
	/** Card swipes only: the memo as a merchant name, and the key its spellings share. */
	merchant: string | null;
	merchant_key: string | null;
	user_id: string | null;
	user_name: string | null;
	beneficiary: string | null;
	donor: string | null;
	anonymous: boolean;
	counterparty_org_id: string | null;
	linked_id: string | null;
	card_id: string | null;
	status: string | null;
	tags: string[];
	receipt_count: number;
	receipts_missing: boolean;
	comment_count: number;
	local_currency: string | null;
	local_amount_cents: number | null;
	occurred_at: string | null;
	time_source: string | null;
	raw: ApiTransaction;
}

export function orgRow(o: ApiOrg, listed = true) {
	const raw = { ...o };
	delete raw.users; // members live in org_members
	return {
		id: o.id,
		slug: o.slug,
		name: o.name,
		listed,
		category: o.category ?? null,
		website: o.website ?? null,
		logo: o.logo ?? null,
		transparent: o.transparent ?? null,
		demo_mode: o.demo_mode ?? null,
		frozen: o.financially_frozen ?? null,
		balance_cents: o.balances?.balance_cents ?? null,
		fee_balance_cents: o.balances?.fee_balance_cents ?? null,
		incoming_balance_cents: o.balances?.incoming_balance_cents ?? null,
		total_raised_cents: o.balances?.total_raised ?? null,
		created_at: o.created_at ?? null,
		raw
	};
}

export function userRow(u: ApiUser) {
	return {
		id: u.id,
		full_name: u.full_name ?? null,
		photo: u.photo ?? null,
		admin: u.admin ?? null,
		auditor: u.auditor ?? null
	};
}

const nameOf = (x: unknown): string | null => {
	if (x && typeof x === 'object' && 'name' in x && typeof x.name === 'string' && x.name.trim()) {
		return x.name.trim();
	}
	return null;
};

/**
 * `ledgerOrgId` is the org whose ledger listed this row. It wins over the
 * row's own `organization.id`, which can name an unlisted org (a private
 * org's deposit can show up on a public org's ledger).
 */
export function transactionRow(input: ApiTransaction, ledgerOrgId?: string): TransactionRow {
	// Drop anonymous donors' details everywhere, including raw. The API
	// already sends "Anonymous", but this keeps it safe if that changes.
	const t: ApiTransaction = structuredClone(input);
	const donation = t.donation as Linked;
	const anonymous = Boolean(donation?.donor?.anonymous);
	if (anonymous && donation) {
		donation.donor = { name: 'Anonymous', anonymous: true };
	}

	const linked = (t.type ? (t[t.type] as Linked) : null) ?? null;
	const user: ApiUser | null = t.user ?? (linked?.user as ApiUser | undefined) ?? null;

	let beneficiary: string | null = null;
	let donor: string | null = null;
	let sourceOrgId: string | null = null;

	switch (t.type) {
		case 'ach_transfer':
		case 'wire_transfer':
		case 'wise_transfer':
			beneficiary = nameOf(linked?.beneficiary);
			break;
		case 'donation':
			donor = anonymous ? 'Anonymous' : nameOf(linked?.donor);
			break;
		case 'invoice':
			donor = nameOf(linked?.sponsor);
			break;
		case 'transfer':
			sourceOrgId = (linked?.source_organization as { id?: string } | undefined)?.id ?? null;
			donor = nameOf(linked?.source_organization);
			break;
	}

	// The linked object's date is a full timestamp for most types (it's when that
	// transfer, donation... was created); for others it's a day only. An invoice is
	// created when it's sent, often days before it's paid, so its time comes from the
	// invoice.paid activity instead.
	const linkedAt =
		t.type !== 'invoice' && typeof linked?.date === 'string' && linked.date.includes('T') ? linked.date : null;

	const local = t.type === 'wise_transfer' || t.type === 'wire_transfer' ? linked : null;

	return {
		id: t.id,
		org_id: ledgerOrgId ?? t.organization.id,
		date: t.date ?? null,
		amount_cents: t.amount_cents,
		memo: t.memo ?? null,
		type: t.type ?? null,
		pending: Boolean(t.pending),
		merchant: t.type === 'card_charge' ? merchantName(t.memo ?? null) : null,
		merchant_key: t.type === 'card_charge' ? merchantKey(t.memo ?? null) : null,
		user_id: user?.id ?? null,
		user_name: user?.full_name ?? null,
		beneficiary,
		donor,
		anonymous,
		counterparty_org_id: sourceOrgId,
		linked_id: typeof linked?.id === 'string' ? linked.id : null,
		card_id: (linked?.card as { id?: string } | undefined)?.id ?? null,
		status: typeof linked?.status === 'string' ? linked.status : null,
		tags: (t.tags ?? []).map((tag) => tag.label).filter(Boolean),
		receipt_count: t.receipts?.count ?? 0,
		receipts_missing: Boolean(t.receipts?.missing),
		comment_count: t.comments?.count ?? 0,
		local_currency: typeof local?.local_currency === 'string' ? local.local_currency : null,
		local_amount_cents: typeof local?.local_amount_cents === 'number' ? local.local_amount_cents : null,
		occurred_at: linkedAt,
		time_source: linkedAt ? 'linked' : null,
		raw: t
	};
}

/** Every user mentioned on a transaction, for the users table. */
export function transactionUsers(t: ApiTransaction): ApiUser[] {
	const out: ApiUser[] = [];
	if (t.user?.id) out.push(t.user);
	const linked = (t.type ? (t[t.type] as Linked) : null) ?? null;
	if (linked?.user?.id) out.push(linked.user);
	return out;
}

/** The per-org endpoints, named as in the URL, with the `object` each returns. */
export const OBJECT_ENDPOINTS = [
	'cards',
	'transfers',
	'invoices',
	'donations',
	'ach_transfers',
	'checks',
	'wire_transfers',
	'wise_transfers',
	'check_deposits',
	'reimbursed_expenses',
	'hcb_fees'
] as const;

/** cards → card, hcb_fees → hcb_fee... matches the `object` field HCB sends. */
export const objectKind = (endpoint: string) => endpoint.replace(/s$/, '');

export type ApiObject = {
	id: string;
	object?: string;
	transaction?: { id?: string; user?: ApiUser | null } | null;
	organization?: { id?: string };
	owner?: ApiUser | null;
	user?: ApiUser | null;
	[field: string]: unknown;
};

const userOf = (o: ApiObject): ApiUser | null => o.owner ?? o.user ?? o.transaction?.user ?? null;

/** A record from a per-org endpoint. `orgId` is the org whose list it came from. */
export function objectRow(input: ApiObject, orgId: string, endpoint: string) {
	const o: ApiObject = structuredClone(input);
	const donor = o.donor as Linked;
	if (donor?.anonymous) o.donor = { name: 'Anonymous', anonymous: true };

	const kind = objectKind(endpoint);
	const user = userOf(o);
	const at = typeof o.issued_at === 'string' ? o.issued_at : typeof o.date === 'string' ? o.date : null;
	const other = (o.source_organization as { id?: string } | undefined)?.id ?? null;
	return {
		id: o.id,
		org_id: orgId,
		kind,
		txn_id: o.transaction?.id ?? null,
		status: typeof o.status === 'string' ? o.status : null,
		amount_cents: typeof o.amount_cents === 'number' ? o.amount_cents : null,
		happened_at: at,
		name: nameOf(o) ?? nameOf(o.beneficiary) ?? nameOf(o.donor) ?? nameOf(o.sponsor),
		user_id: user?.id ?? null,
		user_name: user?.full_name ?? null,
		other_org_id: other && other !== orgId ? other : null,
		raw: o
	};
}

export function objectUsers(o: ApiObject): ApiUser[] {
	return [o.owner, o.user, o.transaction?.user].filter((u): u is ApiUser => Boolean(u?.id));
}

export interface ApiActivity {
	id: string;
	key: string;
	created_at: string;
	organization?: { id?: string } | null;
	user?: ApiUser | null;
	transaction?: { id?: string } | null;
	[field: string]: unknown;
}

export function activityRow(a: ApiActivity) {
	return {
		id: a.id,
		key: a.key,
		created_at: a.created_at,
		org_id: a.organization?.id ?? null,
		user_id: a.user?.id ?? null,
		txn_id: a.transaction?.id ?? null,
		raw: a
	};
}

/** Minimal RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): Record<string, string>[] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (ch === '"') quoted = false;
			else field += ch;
		} else if (ch === '"') quoted = true;
		else if (ch === ',') {
			row.push(field);
			field = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else field += ch;
	}
	if (field || row.length) {
		row.push(field);
		rows.push(row);
	}
	const [header, ...body] = rows;
	if (!header) return [];
	return body
		.filter((r) => r.some((f) => f !== ''))
		.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ''])));
}

/** Child → parent links from an org's sub_organizations.csv, with the tags the parent gave the child. */
export function subOrgLinks(csv: string): { id: string; parent_id: string; tags: string[] }[] {
	return parseCsv(csv)
		.filter((r) => r['ID']?.startsWith('org_') && r['Parent ID']?.startsWith('org_'))
		.map((r) => ({
			id: r['ID'],
			parent_id: r['Parent ID'],
			tags: (r['Tags'] ?? '')
				.split(', ')
				.map((t) => t.trim())
				.filter(Boolean)
		}));
}

export interface ApiDirectoryOrg {
	id: string;
	description?: string | null;
	location?: { country_code?: string | null; country?: string | null; continent?: string | null } | null;
	missions?: unknown[] | null;
	climate?: boolean | null;
	partners?: Record<string, unknown> | null;
}

export function directoryRow(o: ApiDirectoryOrg) {
	const missions = (o.missions ?? [])
		.map((m) => (typeof m === 'string' ? m : ((m as { name?: string })?.name ?? null)))
		.filter((m): m is string => Boolean(m));
	return {
		id: o.id,
		description: o.description?.trim() || null,
		country_code: o.location?.country_code ?? null,
		country: o.location?.country ?? null,
		continent: o.location?.continent ?? null,
		missions,
		climate: o.climate ?? null,
		partners: o.partners && Object.keys(o.partners).length ? o.partners : null
	};
}

/** Rows of an org's CSV export, in file order (newest first). */
export function exportRows(csv: string, orgId: string) {
	return parseCsv(csv)
		.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r['date'] ?? '') && /^-?\d+$/.test(r['amount_cents'] ?? ''))
		.map((r, n) => ({
			org_id: orgId,
			n,
			date: r['date'],
			memo: r['memo'] || null,
			amount_cents: Number(r['amount_cents']),
			tags: r['tags'] || null,
			user_id: r['user_id'] || null,
			user_name: r['user_name'] || null,
			category_slug: r['category_slug'] || null,
			category_label: r['category_label'] || null
		}));
}

/**
 * A card charge looked up with expand=transaction and HCB's ledger engine: a charge that never settled
 * comes back with its transaction at $0, a settled one keeps its amount and isn't pending.
 */
export function chargeState(c: { amount_cents?: number; transaction?: { amount_cents?: number; pending?: boolean } }) {
	const t = c.transaction;
	if (!t || t.amount_cents === undefined) return null;
	if (t.amount_cents === 0 && c.amount_cents) return 'declined';
	return t.pending ? 'pending' : 'settled';
}

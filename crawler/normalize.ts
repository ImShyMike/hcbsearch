// Turns HCB v3 API objects into rows for our tables.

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
	// transfer, donation... was created); for others it's a day only.
	const linkedAt = typeof linked?.date === 'string' && linked.date.includes('T') ? linked.date : null;

	const local = t.type === 'wise_transfer' || t.type === 'wire_transfer' ? linked : null;

	return {
		id: t.id,
		org_id: ledgerOrgId ?? t.organization.id,
		date: t.date ?? null,
		amount_cents: t.amount_cents,
		memo: t.memo ?? null,
		type: t.type ?? null,
		pending: Boolean(t.pending),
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

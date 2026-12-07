// Records from HCB's per-org endpoints (objects) and the activity feed.
import { sql } from './db.ts';
import { WEEKLY_UNDER, currentPeriod, fillMonths, type Unit } from '../months.ts';
import { RECURRING } from './search.ts';

export interface RecordRow {
	id: string;
	kind: string;
	status: string | null;
	amount_cents: number | null;
	happened_at: Date | null;
	name: string | null;
	card_type: string | null;
	user_id: string | null;
	user_name: string | null;
	user_photo: string | null;
	org_slug: string;
	org_name: string;
	other_slug: string | null;
	other_name: string | null;
	txn_id: string | null;
	deleted: boolean;
}

export interface ActivityRow {
	id: string;
	key: string;
	created_at: Date;
	org_slug: string | null;
	org_name: string | null;
	user_id: string | null;
	user_name: string | null;
	user_photo: string | null;
	txn_id: string | null;
	txn_memo: string | null;
	has_txn: boolean;
}

const LIMIT = 200;

/**
 * The matching transaction on the record's own org, when we have it. HCB
 * sometimes gives a record a different transaction id than the org's ledger
 * uses for the same row, or the other org's row for a transfer, so the
 * record's own id (a transaction's linked_id) is tried too.
 */
const recordSelect = sql`
	select r.id, r.kind, r.status, r.amount_cents::float8 as amount_cents, r.happened_at, r.name,
		r.raw ->> 'type' as card_type, r.user_id, r.user_name,
		(select u.photo from users u where u.id = r.user_id) as user_photo,
		o.slug as org_slug, o.name as org_name, x.slug as other_slug, x.name as other_name,
		t.id as txn_id, r.deleted_at is not null as deleted
	from objects r
	join orgs o on o.id = r.org_id
	left join orgs x on x.id = r.other_org_id
	left join lateral (
		select t.id from transactions t
		where t.org_id = r.org_id and (t.id = r.txn_id or t.linked_id = r.id)
		order by t.id = r.txn_id desc limit 1
	) t on true
`;

// HCB lists a card grant's card with the org's cards, but shows it as part of
// the grant, so card lists leave grant cards out.
const notGrantCard = sql`not exists (select 1 from grant_cards gc where gc.card_id = r.id)
	and not exists (select 1 from card_grants cg where cg.card_id = r.id)`;

export interface GrantRow {
	id: string;
	purpose: string | null;
	recipient: string | null;
	status: string | null;
	amount_cents: number;
	balance_cents: number;
	created_at: Date;
	user_id: string | null;
	user_name: string | null;
	user_photo: string | null;
	org_slug: string;
	org_name: string;
}

const grantSelect = sql`
	select g.id, g.purpose, g.recipient, g.status, g.amount_cents::float8 as amount_cents,
		g.balance_cents::float8 as balance_cents, g.created_at, g.user_id, u.full_name as user_name, coalesce(u.photo, g.recipient_photo) as user_photo,
		o.slug as org_slug, o.name as org_name
	from card_grants g
	join orgs o on o.id = g.org_id
	left join users u on u.id = g.user_id
`;

/** An org's card grants, newest first, and how many it has in all. */
export async function orgGrants(orgId: string) {
	const [rows, [{ total }]] = await Promise.all([
		sql<GrantRow[]>`${grantSelect} where g.org_id = ${orgId} order by g.created_at desc, g.id limit ${LIMIT}`,
		sql<{ total: number }[]>`select count(*)::int as total from card_grants where org_id = ${orgId}`
	]);
	return { grants: [...rows], grantTotal: total };
}

export async function userGrants(userId: string) {
	return [...(await sql<GrantRow[]>`${grantSelect} where g.user_id = ${userId} order by g.created_at desc, g.id limit ${LIMIT}`)];
}

export async function orgRecords(orgId: string) {
	const [cards, offLedger] = await Promise.all([
		sql<RecordRow[]>`${recordSelect}
			where r.org_id = ${orgId} and r.kind = 'card' and r.deleted_at is null and ${notGrantCard}
			order by r.happened_at desc nulls last limit ${LIMIT}`,
		// Records that never became a transaction here: rejected transfers, bounced check deposits...
		// Unpaid invoices are under their sponsor instead.
		sql<RecordRow[]>`${recordSelect}
			where r.org_id = ${orgId} and r.kind not in ('card', 'invoice') and r.deleted_at is null and t.id is null
			order by r.happened_at desc nulls last limit ${LIMIT}`
	]);
	return { cards: [...cards], offLedger: [...offLedger] };
}

export async function userCards(userId: string) {
	return [
		...(await sql<RecordRow[]>`${recordSelect}
			where r.user_id = ${userId} and r.kind = 'card' and r.deleted_at is null and ${notGrantCard}
			order by r.happened_at desc nulls last limit ${LIMIT}`)
	];
}

export async function txnRecords(txnId: string, linkedId: string | null) {
	return [
		...(await sql<RecordRow[]>`${recordSelect}
			where r.txn_id = ${txnId} or r.id = ${linkedId ?? ''} order by r.org_id`)
	];
}

const activitySelect = sql`
	select a.id, a.key, a.created_at, o.slug as org_slug, o.name as org_name,
		a.user_id, u.full_name as user_name, u.photo as user_photo, a.txn_id, t.memo as txn_memo, t.id is not null as has_txn
	from activities a
	left join orgs o on o.id = a.org_id
	left join users u on u.id = a.user_id
	left join transactions t on t.id = a.txn_id
`;

export async function activityFor(filter: { org?: string; user?: string; txn?: string }, limit = 50) {
	const where = filter.txn
		? sql`a.txn_id = ${filter.txn}`
		: filter.user
			? sql`a.user_id = ${filter.user}`
			: sql`a.org_id = ${filter.org ?? ''}`;
	const order = filter.txn ? sql`a.created_at asc` : sql`a.created_at desc`;
	return [...(await sql<ActivityRow[]>`${activitySelect} where ${where} order by ${order} limit ${limit}`)];
}

export interface PaymentRow {
	n: number;
	kind: string;
	created_at: Date;
	status: string | null;
	name: string | null;
	purpose: string | null;
	amount_cents: number;
	txn_id: string | null;
}

/** An org's payments page (ACH, checks, wires...), newest first, including ones that never became a transaction. */
export async function orgPayments(orgId: string) {
	const [rows, [{ total }]] = await Promise.all([
		sql<PaymentRow[]>`
			select p.n, p.kind, p.created_at, p.status, p.name, p.purpose, p.amount_cents::float8 as amount_cents,
				(select t.id from transactions t where t.id = p.txn_id and t.deleted_at is null) as txn_id
			from payments p where p.org_id = ${orgId}
			order by p.created_at desc, p.n limit ${LIMIT}
		`,
		sql<{ total: number }[]>`select count(*)::int as total from payments where org_id = ${orgId}`
	]);
	return { payments: [...rows], paymentTotal: total };
}

export interface SponsorRow {
	id: string;
	name: string;
	invoices: number;
	paid: number;
	open: number;
	void: number;
	/** Paid invoices that have a transaction, which is what the sponsor: search finds. */
	txns: number;
	last: Date | null;
}

/** An org's sponsors from its invoices, biggest payers first. Void invoices are kept apart, since they were never owed. */
export async function orgSponsors(orgId: string) {
	const rows = await sql<SponsorRow[]>`
		select d.raw->'sponsor'->>'id' as id, trim(mode() within group (order by d.raw->'sponsor'->>'name')) as name,
			count(*)::int as invoices,
			coalesce(sum(d.amount_cents) filter (where d.status = 'paid'), 0)::float8 as paid,
			coalesce(sum(d.amount_cents) filter (where d.status = 'open'), 0)::float8 as open,
			coalesce(sum(d.amount_cents) filter (where d.status = 'void'), 0)::float8 as void,
			count(t.id)::int as txns,
			max(d.happened_at) as last
		from objects d
		left join transactions t on t.id = d.txn_id and t.deleted_at is null and t.type = 'invoice'
		where d.org_id = ${orgId} and d.kind = 'invoice' and d.deleted_at is null and d.raw->'sponsor'->>'id' is not null
		group by 1
		order by paid desc, open desc, invoices desc
	`;
	return [...rows];
}

export interface InvoiceRow {
	id: string;
	sponsor_id: string;
	status: string | null;
	amount_cents: number;
	happened_at: Date | null;
	txn_id: string | null;
}

/** An org's invoices, newest first, for the list under each sponsor. */
export async function orgInvoices(orgId: string) {
	return [
		...(await sql<InvoiceRow[]>`
			select d.id, d.raw->'sponsor'->>'id' as sponsor_id, d.status, d.amount_cents::float8 as amount_cents, d.happened_at, t.id as txn_id
			from objects d
			left join transactions t on t.id = d.txn_id and t.deleted_at is null
			where d.org_id = ${orgId} and d.kind = 'invoice' and d.deleted_at is null
			order by d.happened_at desc nulls last, d.id
		`)
	];
}

// One donor: all anonymous donors together, since they can't be told apart; others by avatar,
// which HCB makes from the donor's email, or by name when there's none. The key itself never leaves the server.
const donorKey = sql`md5(case when (d.raw->'donor'->>'anonymous')::boolean then 'anonymous'
	else coalesce(d.raw->'donor'->>'avatar', 'name:' || lower(trim(d.raw->'donor'->>'name'))) end)`;
const DONORS_SHOWN = 100;

export interface DonorRow {
	id: string;
	name: string;
	avatar: string | null;
	anonymous: boolean;
	donations: number;
	total: number;
	/** Their first and latest monthly donation, not counting refunds. */
	monthly_first: Date | null;
	monthly_last: Date | null;
	last: Date | null;
}

export interface DonationRow {
	id: string;
	donor_id: string;
	status: string | null;
	amount_cents: number;
	happened_at: Date | null;
	recurring: boolean;
	txn_id: string | null;
}

/** How many donors an org has who gave their name, and whether any gave anonymously, for the tab. */
export async function orgDonorCount(orgId: string) {
	const [row] = await sql<{ named: number; anonymous: boolean }[]>`
		select count(distinct ${donorKey}) filter (where not (d.raw->'donor'->>'anonymous')::boolean)::int as named,
			coalesce(bool_or((d.raw->'donor'->>'anonymous')::boolean), false) as anonymous
		from objects d where d.org_id = ${orgId} and d.kind = 'donation' and d.deleted_at is null
	`;
	return row;
}

/**
 * An org's donors, biggest givers first, with their newest donations unless `withDonations` is false.
 * Refunded donations don't count toward totals.
 * Anonymous donors come first as one row, since they aren't one person.
 */
export async function orgDonors(orgId: string, withDonations = true) {
	const rows = await sql<DonorRow[]>`
		select ${donorKey} as id,
			trim(mode() within group (order by d.raw->'donor'->>'name')) as name,
			mode() within group (order by d.raw->'donor'->>'avatar') as avatar,
			bool_or((d.raw->'donor'->>'anonymous')::boolean) as anonymous,
			count(*) filter (where d.status <> 'refunded')::int as donations,
			coalesce(sum(d.amount_cents) filter (where d.status <> 'refunded'), 0)::float8 as total,
			min(d.happened_at) filter (where (d.raw->>'recurring')::boolean and d.status <> 'refunded') as monthly_first,
			max(d.happened_at) filter (where (d.raw->>'recurring')::boolean and d.status <> 'refunded') as monthly_last,
			max(d.happened_at) as last
		from objects d
		where d.org_id = ${orgId} and d.kind = 'donation' and d.deleted_at is null
		group by 1
		order by bool_or((d.raw->'donor'->>'anonymous')::boolean) desc, total desc, last desc nulls last
		limit ${DONORS_SHOWN + 1}
	`;
	const donors = [...rows.filter((d) => d.anonymous), ...rows.filter((d) => !d.anonymous).slice(0, DONORS_SHOWN)];
	const ids = donors.map((d) => d.id);
	const donations = ids.length && withDonations
		? await sql<DonationRow[]>`
				select id, donor_id, status, amount_cents, happened_at, recurring, txn_id from (
					select d.id, ${donorKey} as donor_id, d.status, d.amount_cents::float8 as amount_cents, d.happened_at,
						coalesce((d.raw->>'recurring')::boolean, false) as recurring,
						t.id as txn_id,
						row_number() over (partition by ${donorKey} order by d.happened_at desc nulls last, d.id) as n
					from objects d
					left join transactions t on t.id = d.txn_id and t.deleted_at is null
					where d.org_id = ${orgId} and d.kind = 'donation' and d.deleted_at is null
				) x
				where donor_id = any(${ids}) and n <= 50
				order by happened_at desc nulls last, id
			`
		: [];
	return { donors, donations: [...donations] };
}

/** Money in and out of an org per month, from its ledger. Like HCB's totals, a repayment comes off money out instead of counting as money in. */
async function orgMonths(orgId: string, unit: Unit) {
	const rows = await sql<{ month: string; inflow: number; outflow: number; recurring: number; repaid: number }[]>`
		select ${periodOf(unit)} as month,
			coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::float8 as inflow,
			coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as outflow,
			coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0 and t.type = 'donation' and ${RECURRING}), 0)::float8 as recurring,
			coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0 and t.category_slug = 'repayment'), 0)::float8 as repaid
		from transactions t
		where t.org_id = ${orgId} and t.source = 'ledger' and t.deleted_at is null and t.date is not null
		group by 1 order by 1
	`;
	const months = rows.map(({ repaid, ...m }) => {
		const outflow = m.outflow - repaid;
		// A repayment bigger than the month's spending leaves the rest as money in, so the month's net stays the same.
		return { ...m, inflow: m.inflow - repaid - Math.min(0, outflow), outflow: Math.max(0, outflow) };
	});
	return fillMonths(months, currentPeriod(unit), unit);
}

/** A transaction's month, or the Monday of its week. */
export const periodOf = (unit: Unit) =>
	unit === 'week' ? sql`to_char(date_trunc('week', t.date), 'YYYY-MM-DD')` : sql`to_char(t.date, 'YYYY-MM')`;

/** An org's money per month, or per week when its history is too short for months to say much. */
export async function orgPeriods(orgId: string) {
	const months = await orgMonths(orgId, 'month');
	if (months.length >= WEEKLY_UNDER) return { unit: 'month' as Unit, months };
	return { unit: 'week' as Unit, months: await orgMonths(orgId, 'week') };
}

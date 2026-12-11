// Money sent by ACH, check, wire, Wise or PayPal, grouped by who got it.
import { sql } from './db.ts';
import { WEEKLY_UNDER, type Unit } from '../months.ts';
import { spentPer } from './merchants.ts';

/** The payments to one payee, whatever the case of their name. Written out so the payee index matches. */
export const atPayee = (name: string) =>
	sql`t.type in ('ach_transfer', 'check', 'wire_transfer', 'wise_transfer', 'paypal_transfer') and lower(t.beneficiary) = ${name.toLowerCase()}`;

const COUNTED = sql`t.deleted_at is null and not t.ledger_dup and not t.never_settled and t.amount_cents < 0`;

export interface PayeeSummary {
	name: string;
	payments: number;
	paid: number;
	orgs: number;
	first: string | null;
}

/** Totals for the payments to a payee, or undefined when there are none. */
export async function payeeSummary(name: string) {
	const [summary] = await sql<PayeeSummary[]>`
		select mode() within group (order by t.beneficiary) as name, count(*)::int as payments,
			(-sum(t.amount_cents))::float8 as paid, count(distinct t.org_id)::int as orgs, min(t.date)::text as first
		from transactions t where ${COUNTED} and ${atPayee(name)}
		having count(*) > 0
	`;
	return summary;
}

export async function payee(name: string) {
	const where = sql`${COUNTED} and ${atPayee(name)}`;
	const [summary, months, kinds, orgs, biggest] = await Promise.all([
		payeeSummary(name),
		spentPer(where, 'month'),
		sql<{ type: string; n: number }[]>`
			select t.type, count(*)::int as n from transactions t where ${where} group by 1 order by 2 desc
		`,
		sql<{ slug: string; name: string; logo: string | null; payments: number; paid: number }[]>`
			select o.slug, o.name, o.logo, count(*)::int as payments, (-sum(t.amount_cents))::float8 as paid
			from transactions t join orgs o on o.id = t.org_id
			where ${where}
			group by o.slug, o.name, o.logo
			order by paid desc
			limit 12
		`,
		sql<{ id: string; date: string | null; amount_cents: number; memo: string | null; org_slug: string; org_name: string }[]>`
			select t.id, t.date::text, t.amount_cents::float8 as amount_cents, t.memo, o.slug as org_slug, o.name as org_name
			from transactions t join orgs o on o.id = t.org_id
			where ${where}
			order by t.amount_cents asc
			limit 12
		`
	]);
	if (!summary) return null;
	const unit: Unit = months.length >= WEEKLY_UNDER ? 'month' : 'week';
	return {
		summary,
		unit,
		months: unit === 'month' ? months : await spentPer(where, 'week'),
		kinds: [...kinds],
		orgs: [...orgs],
		biggest: [...biggest]
	};
}

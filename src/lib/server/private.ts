// Orgs whose finances aren't public on HCB, known only by the name in their transfers with public orgs.
import { sql } from './db.ts';
import { WEEKLY_UNDER, chartEnd, fillMonths, type Unit } from '../months.ts';

export interface PrivateOrg {
	slug: string;
	name: string;
	transfers: number;
	received: number;
	sent: number;
	first_date: string | null;
	last_date: string | null;
}

export interface PrivatePartner {
	slug: string;
	name: string;
	transfers: number;
	received: number;
	sent: number;
}

/** The transactions of a private org's page: transfers that name it, unless HCB showed the other side. */
export const privateScope = (slug: string) => sql`t.other_slug = ${slug} and (t.transfer_lookup is null or t.transfer_lookup = 'private')`;

const period = (unit: Unit) => (unit === 'week' ? sql`to_char(date_trunc('week', t.date), 'YYYY-MM-DD')` : sql`to_char(t.date, 'YYYY-MM')`);

// Amounts are stored from the public org's side, so its money out is the private org's money in.
async function per(slug: string, unit: Unit) {
	const rows = await sql<{ month: string; inflow: number; outflow: number }[]>`
		select ${period(unit)} as month,
			coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as inflow,
			coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::float8 as outflow
		from transactions t where ${privateScope(slug)} and t.deleted_at is null and t.date is not null
		group by 1 order by 1
	`;
	return fillMonths([...rows], chartEnd(rows, unit), unit);
}

export async function privateOrg(slug: string) {
	const [org] = await sql<PrivateOrg[]>`
		select slug, name, transfers, received_cents::float8 as received, sent_cents::float8 as sent,
			first_date::text, last_date::text
		from private_orgs where slug = ${slug}
	`;
	if (!org) return null;
	const [months, partners] = await Promise.all([
		per(slug, 'month'),
		sql<PrivatePartner[]>`
			select o.slug, o.name, count(*)::int as transfers,
				coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::float8 as received,
				coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::float8 as sent
			from transactions t join orgs o on o.id = t.org_id
			where ${privateScope(slug)} and t.deleted_at is null
			group by o.slug, o.name
			order by sum(abs(t.amount_cents)) desc, o.name
			limit 20
		`
	]);
	const unit: Unit = months.length >= WEEKLY_UNDER ? 'month' : 'week';
	return { org, unit, months: unit === 'month' ? months : await per(slug, 'week'), partners: [...partners] };
}

import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { activityFor, orgGrants, orgPayments, orgPeriods, orgDonorCount, orgDonors, orgInvoices, orgRecords, orgSponsors } from '#lib/server/records.ts';
import { readParams, search } from '#lib/server/search.ts';
import { withBalance, type Month } from '#lib/months.ts';
import type { PageServerLoad } from './$types';

// The balance line is worked back from today's balance, so it's only drawn when the ledger adds up to it.
// Otherwise money the ledger doesn't show would shift the whole line. A gap too small to see next to
// the line's highest point (money still on its way in, say) is fine.
function balanceFits(months: Month[], balance: number | null) {
	if (balance === null) return false;
	const ledger = months.reduce((n, m) => n + m.inflow - m.outflow, 0);
	const peak = Math.max(...withBalance(months, balance).map((m) => Math.abs(m.balance!)), 0);
	return Math.abs(balance - ledger) <= Math.max(10_000, peak * 0.01);
}

const ORG_TABS = ['transactions', 'grants', 'cards', 'payments', 'donors', 'sponsors', 'members', 'activity', 'suborgs', 'records'] as const;

export const load: PageServerLoad = async ({ params, url }) => {
	const [org] = await sql<
		{
			id: string;
			slug: string;
			name: string;
			category: string | null;
			website: string | null;
			logo: string | null;
			frozen: boolean | null;
			stale: boolean;
			listed: boolean;
			balance_cents: number | null;
			total_raised_cents: number | null;
			incoming_balance_cents: number | null;
			txn_total: number | null;
			txn_crawled_at: Date | null;
			objects_crawled_at: Date | null;
			created_at: Date | null;
			description: string | null;
			country: string | null;
		}[]
	>`
		select id, slug, name, category, website, logo, frozen, stale, listed, description, country,
			balance_cents::float8 as balance_cents, total_raised_cents::float8 as total_raised_cents,
			incoming_balance_cents::float8 as incoming_balance_cents,
			txn_total, txn_crawled_at, objects_crawled_at, created_at
		from orgs where slug = ${params.slug} or id = ${params.slug}
	`;
	if (!org) error(404, 'Organization not found');

	const tab = ORG_TABS.find((t) => t === url.searchParams.get('tab')) ?? 'transactions';

	const [members, result, records, grants, payments, activity, [parent], children, [{ txns }], periods, [{ monthly }], sponsors, invoices, donorCount, donors] = await Promise.all([
		sql<{ id: string; full_name: string | null; photo: string | null; admin: boolean | null; auditor: boolean | null }[]>`
			select u.id, u.full_name, u.photo, u.admin, u.auditor from org_members m join users u on u.id = m.user_id
			where m.org_id = ${org.id} order by u.full_name
		`,
		tab === 'transactions' ? search(readParams(url), [sql`t.org_id = ${org.id}`]) : null,
		orgRecords(org.id),
		orgGrants(org.id),
		orgPayments(org.id),
		activityFor({ org: org.id }, 30),
		sql<{ slug: string; name: string }[]>`
			select o.slug, o.name from org_parents p join orgs o on o.id = p.parent_id where p.id = ${org.id}
		`,
		sql<{ slug: string; name: string; logo: string | null }[]>`
			select o.slug, o.name, o.logo from org_parents p join orgs o on o.id = p.id
			where p.parent_id = ${org.id} and not o.stale order by o.name
		`,
		sql<{ txns: number }[]>`
			select count(*)::int as txns from transactions t where t.org_id = ${org.id} and t.deleted_at is null and not t.ledger_dup
		`,
		tab === 'transactions' ? orgPeriods(org.id) : { unit: 'month' as const, months: [] },
		// HCB's recurring donations come once a month, so the last 30 days hold about one per donor.
		sql<{ monthly: number }[]>`
			select count(*)::int as monthly from objects
			where org_id = ${org.id} and kind = 'donation' and (raw->>'recurring')::boolean and status <> 'refunded'
				and deleted_at is null and happened_at > now() - interval '30 days'
		`,
		orgSponsors(org.id),
		tab === 'sponsors' ? orgInvoices(org.id) : [],
		orgDonorCount(org.id),
		tab === 'donors' ? orgDonors(org.id) : { donors: [], donations: [] }
	]);

	return {
		org,
		tab,
		txns,
		monthly,
		sponsors,
		invoices,
		donorCount,
		...donors,
		members: [...members],
		result,
		...records,
		...grants,
		...payments,
		activity,
		parent: parent ?? null,
		children: [...children],
		unit: periods.unit,
		months: balanceFits(periods.months, org.balance_cents) ? withBalance(periods.months, org.balance_cents!) : periods.months
	};
};

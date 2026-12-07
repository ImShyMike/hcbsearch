import { error } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { activityFor, orgGrants, orgPayments, orgDonorCount, orgDonors, orgInvoices, orgRecords, orgSponsors } from '#lib/server/records.ts';
import { readParams, search } from '#lib/server/search.ts';
import { findOrg, orgCashflow, orgFamily, orgMembers, orgMonthlyDonors, orgTxnCount } from '#lib/server/orgs.ts';
import type { PageServerLoad } from './$types';

const ORG_TABS = ['transactions', 'grants', 'cards', 'payments', 'donors', 'sponsors', 'members', 'activity', 'suborgs', 'records'] as const;

export const load: PageServerLoad = async ({ params, url }) => {
	const org = await findOrg(params.slug);
	if (!org) error(404, 'Organization not found');

	const tab = ORG_TABS.find((t) => t === url.searchParams.get('tab')) ?? 'transactions';

	const [members, result, records, grants, payments, activity, family, txns, periods, monthly, sponsors, invoices, donorCount, donors] = await Promise.all([
		orgMembers(org.id),
		tab === 'transactions' ? search(readParams(url), [sql`t.org_id = ${org.id}`]) : null,
		orgRecords(org.id),
		orgGrants(org.id),
		orgPayments(org.id),
		activityFor({ org: org.id }, 30),
		orgFamily(org.id),
		orgTxnCount(org.id),
		tab === 'transactions' ? orgCashflow(org) : { unit: 'month' as const, months: [] },
		orgMonthlyDonors(org.id),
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
		members,
		result,
		...records,
		...grants,
		...payments,
		activity,
		...family,
		unit: periods.unit,
		months: periods.months
	};
};

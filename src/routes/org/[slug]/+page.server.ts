import { error, redirect } from '@sveltejs/kit';
import { sql } from '#lib/server/db.ts';
import { activityFor, orgGrants, orgPayments, orgDonorCount, orgDonors, orgInvoices, orgRecords, orgSponsors } from '#lib/server/records.ts';
import { pageOf, readParams, search } from '#lib/server/search.ts';
import { findOrg, orgCashflow, orgFamily, orgMembers, orgMonthlyDonors, orgTxnCount } from '#lib/server/orgs.ts';
import { daily, flows, merchantSpend } from '#lib/server/viz.ts';
import type { PageServerLoad } from './$types';

const ORG_TABS = ['transactions', 'charts', 'grants', 'cards', 'payments', 'donors', 'sponsors', 'members', 'activity', 'suborgs', 'records'] as const;

export const load: PageServerLoad = async ({ params, url }) => {
	const org = await findOrg(params.slug);
	if (!org) {
		// An org with transparency mode off has a page of its transfers instead.
		const [priv] = await sql<{ slug: string }[]>`select slug from private_orgs where slug = ${params.slug.toLowerCase()}`;
		if (priv) redirect(307, `/private/${priv.slug}`);
		error(404, 'Organization not found');
	}

	const tab = ORG_TABS.find((t) => t === url.searchParams.get('tab')) ?? 'transactions';
	// ?at=<txn> opens the page of the list that transaction is on, to highlight it there.
	const query = readParams(url);
	const at = tab === 'transactions' ? url.searchParams.get('at') : null;
	const atPage = at && !url.searchParams.has('page') ? await pageOf(query, [sql`t.org_id = ${org.id}`], at) : null;
	if (atPage) query.page = atPage;

	const [members, result, records, grants, payments, activity, family, txns, periods, monthly, sponsors, invoices, donorCount, donors, charts] = await Promise.all([
		orgMembers(org.id),
		tab === 'transactions' ? search(query, [sql`t.org_id = ${org.id}`]) : null,
		orgRecords(org.id),
		orgGrants(org.id),
		orgPayments(org.id),
		activityFor({ org: org.id }, 30),
		orgFamily(org.id),
		orgTxnCount(org.id),
		orgCashflow(org),
		orgMonthlyDonors(org.id),
		orgSponsors(org.id),
		tab === 'sponsors' ? orgInvoices(org.id) : [],
		orgDonorCount(org.id),
		tab === 'donors' ? orgDonors(org.id) : { donors: [], donations: [] },
		tab === 'charts' ? Promise.all([daily(sql`t.org_id = ${org.id}`), flows(sql`t.org_id = ${org.id}`), merchantSpend(sql`t.org_id = ${org.id}`)]) : null
	]);

	return {
		org,
		tab,
		at,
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
		days: charts?.[0] ?? null,
		flows: charts?.[1] ?? null,
		spend: charts?.[2] ?? null,
		...family,
		unit: periods.unit,
		months: periods.months
	};
};

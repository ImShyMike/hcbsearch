// One organization: its figures, money per month, donors, sponsors, grants, cards, payments, team and activity.
import * as z from 'zod';
import { sql } from '../db.ts';
import { activityFor, orgDonorCount, orgDonors, orgGrants, orgInvoices, orgPayments, orgRecords, orgSponsors, type ActivityRow, type GrantRow, type RecordRow } from '../records.ts';
import { orgCashflow, orgFamily, orgMembers, orgMonthlyDonors, orgTxnCount } from '../orgs.ts';
import { activityLabel } from '../../activity.ts';
import { daily, flows, merchantSpend } from '../viz.ts';
import { compact, day, dayRow, flowRow, merchantLink, orgArg, orgHead, orgRef, txnLink, usd, type Kit } from './kit.ts';

const ORG = z.string().trim().min(1).max(300).describe('Slug (as in hcb.hackclub.com/<slug>), org_ ID, HCB link or exact name');

export const grantRow = (k: Kit, g: GrantRow) =>
	compact({
		id: g.id,
		purpose: g.purpose,
		recipient: g.user_name ?? g.recipient,
		user_id: g.user_id,
		status: g.status,
		amount_usd: usd(g.amount_cents),
		balance_usd: usd(g.balance_cents),
		created_at: day(g.created_at),
		org: g.org_slug,
		url: k.link(`/grant/${g.id}`)
	});

export const cardRow = (k: Kit, r: RecordRow) =>
	compact({
		id: r.id,
		name: r.name,
		type: r.card_type,
		status: r.status,
		holder: r.user_name,
		user_id: r.user_id,
		issued_at: day(r.happened_at),
		org: r.org_slug,
		url: k.link(`/card/${r.id}`)
	});

export const activityRow = (k: Kit, a: ActivityRow) =>
	compact({
		at: a.created_at,
		what: activityLabel(a.key),
		org: a.org_slug,
		person: a.user_name,
		transaction: a.has_txn ? a.txn_id : null,
		memo: a.txn_memo,
		url: a.has_txn && a.txn_id ? k.link(`/txn/${a.txn_id}`) : null
	});

export function registerOrg(k: Kit) {
	k.tool(
		'get_org',
		'Get an organization',
		'An organization\'s figures (balance, total raised, transactions), description, the message it wrote on HCB (Markdown), parent and sub-organizations, team size, donor counts and when its data was last checked. Pass its slug, ID, link or exact name. If it has no_longer_public, the organization went private and these figures are an old copy from balance_checked_at. Say both when you use them.',
		z.object({ org: ORG }),
		async ({ org: arg }) => {
			const org = await orgArg(arg);
			const [family, txns, monthly, donors, [counts]] = await Promise.all([
				orgFamily(org.id),
				orgTxnCount(org.id),
				orgMonthlyDonors(org.id),
				orgDonorCount(org.id),
				sql<{ members: number; grants: number; payments: number; sponsors: number }[]>`
					select (select count(*)::int from org_members where org_id = ${org.id}) as members,
						(select count(*)::int from card_grants where org_id = ${org.id}) as grants,
						(select count(*)::int from payments where org_id = ${org.id}) as payments,
						(select count(distinct raw->'sponsor'->>'id')::int from objects
							where org_id = ${org.id} and kind = 'invoice' and deleted_at is null) as sponsors
				`
			]);
			return compact({
				...orgHead(k, org),
				message: org.message,
				transactions: txns,
				team_members: counts.members,
				named_donors: donors.named,
				has_anonymous_donors: donors.anonymous,
				monthly_donors: monthly,
				sponsors: counts.sponsors,
				card_grants: counts.grants,
				payments: counts.payments,
				part_of: family.parent && orgRef(k, family.parent),
				sub_orgs_total: family.children.length,
				sub_orgs: family.children.slice(0, 50).map((c) => compact({ ...orgRef(k, c), tags: c.tags }))
			});
		}
	);

	k.tool(
		'org_cashflow',
		'Money in and out over time',
		'Money in and out of an organization per month (per week when its history is under a year), newest last, with monthly donations and the balance at the end of each period when the ledger adds up to today\'s balance. The balance counts pending card transactions, which HCB\'s own balance leaves out until they settle, so the last one can be lower than get_org\'s. For an organization with nothing new in over two months, the periods end at its last activity. Repayments come off money out, like on HCB.',
		z.object({ org: ORG, periods: z.number().int().min(1).max(240).default(24).describe('How many recent periods to return') }),
		async ({ org: arg, periods }) => {
			const org = await orgArg(arg);
			const { unit, months } = await orgCashflow(org);
			const sum = (f: (m: (typeof months)[number]) => number) => usd(months.reduce((n, m) => n + f(m), 0));
			return {
				org: orgRef(k, org),
				unit,
				all_time: { in_usd: sum((m) => m.inflow), out_usd: sum((m) => m.outflow), first_period: months[0]?.month ?? null },
				balance_known: months.some((m) => m.balance !== undefined),
				periods: months.slice(-periods).map((m) =>
					compact({
						period: m.month,
						in_usd: usd(m.inflow),
						out_usd: usd(m.outflow),
						monthly_donations_usd: m.recurring ? usd(m.recurring) : null,
						balance_usd: m.balance === undefined ? null : usd(m.balance)
					})
				)
			};
		}
	);

	k.tool(
		'org_breakdown',
		'Where its money comes from and goes',
		"One organization's money in and out by kind (donations, transfers, card spending, bank deposits...), biggest first, and its card spending by merchant, card grant spending included. With per_day, also transactions and money in and out for each day of the last year. The same numbers as the Charts tab on its page.",
		z.object({
			org: ORG,
			merchants: z.number().int().min(1).max(100).default(24).describe('How many merchants to list; the rest are added up'),
			per_day: z.boolean().default(false)
		}),
		async ({ org: arg, merchants, per_day }) => {
			const org = await orgArg(arg);
			const scope = sql`t.org_id = ${org.id}`;
			const [money, spend, days] = await Promise.all([flows(scope), merchantSpend(scope, merchants), per_day ? daily(scope) : null]);
			return compact({
				org: orgRef(k, org),
				money_in: money.in.map(flowRow),
				money_out: money.out.map(flowRow),
				card_spending_by_merchant: spend.merchants.map((m) => ({ name: m.name, swipes: m.swipes, spent_usd: usd(m.spent), url: merchantLink(k, m.name) })),
				other_merchants: spend.others,
				other_merchants_spent_usd: spend.others ? usd(spend.rest) : null,
				per_day: days?.days.map(dayRow),
				url: k.link(`/org/${org.slug}?tab=charts`)
			});
		}
	);

	k.tool(
		'org_donors',
		'Donors',
		'An organization\'s donors, biggest givers first, from its public donation records. Refunds don\'t count. All anonymous donations are one row.',
		z.object({ org: ORG, limit: z.number().int().min(1).max(100).default(25) }),
		async ({ org: arg, limit }) => {
			const org = await orgArg(arg);
			const [{ donors }, count, monthly] = await Promise.all([orgDonors(org.id, false), orgDonorCount(org.id), orgMonthlyDonors(org.id)]);
			return {
				org: orgRef(k, org),
				named_donors: count.named,
				monthly_donors: monthly,
				donors: donors.slice(0, limit).map((d) =>
					compact({
						name: d.anonymous ? 'Anonymous donors' : d.name,
						anonymous: d.anonymous,
						donations: d.donations,
						total_usd: usd(d.total),
						gave_monthly_from: day(d.monthly_first),
						gave_monthly_until: day(d.monthly_last),
						last_donation: day(d.last)
					})
				)
			};
		}
	);

	k.tool(
		'org_sponsors',
		'Sponsors and invoices',
		'Who an organization invoiced (its sponsors), with paid, open and void totals, plus its newest invoices.',
		z.object({ org: ORG, limit: z.number().int().min(1).max(100).default(25) }),
		async ({ org: arg, limit }) => {
			const org = await orgArg(arg);
			const [sponsors, invoices] = await Promise.all([orgSponsors(org.id), orgInvoices(org.id)]);
			const names = new Map(sponsors.map((s) => [s.id, s.name]));
			return {
				org: orgRef(k, org),
				sponsors_total: sponsors.length,
				sponsors: sponsors.slice(0, limit).map((s) =>
					compact({
						name: s.name,
						invoices: s.invoices,
						paid_usd: usd(s.paid),
						open_usd: s.open ? usd(s.open) : null,
						void_usd: s.void ? usd(s.void) : null,
						last_invoice: day(s.last),
						transactions_url: k.link(`/?q=${encodeURIComponent(`sponsor:${s.id}`)}`)
					})
				),
				invoices_total: invoices.length,
				newest_invoices: invoices.slice(0, limit).map((i) =>
					compact({ id: i.id, sponsor: names.get(i.sponsor_id), status: i.status, amount_usd: usd(i.amount_cents), date: day(i.happened_at), transaction: i.txn_id, url: txnLink(k, i.txn_id) })
				)
			};
		}
	);

	k.tool(
		'org_grants',
		'Card grants given',
		'Card grants an organization gave out, newest first: who got them, for what, how much and what\'s left.',
		z.object({
			org: ORG,
			status: z
				.enum(['active', 'invited', 'returned', 'expired', 'converted', 'frozen', 'fraudulent'])
				.optional()
				.describe('Only grants with this status. returned means canceled with the rest sent back; converted means turned into a reimbursement'),
			limit: z.number().int().min(1).max(200).default(25)
		}),
		async ({ org: arg, status, limit }) => {
			const org = await orgArg(arg);
			const { grants, grantTotal } = await orgGrants(org.id);
			const rows = status ? grants.filter((g) => g.status?.toLowerCase().split(' ')[0] === status) : grants;
			return { org: orgRef(k, org), total: grantTotal, ...(status ? { matching: rows.length } : {}), rows: rows.slice(0, limit).map((g) => grantRow(k, g)) };
		}
	);

	k.tool(
		'org_cards',
		'Cards',
		'The cards an organization issued (cards that belong to card grants are under org_grants instead), newest first.',
		z.object({ org: ORG, limit: z.number().int().min(1).max(200).default(50) }),
		async ({ org: arg, limit }) => {
			const org = await orgArg(arg);
			const { cards } = await orgRecords(org.id);
			return {
				org: orgRef(k, org),
				more: cards.length > limit,
				rows: cards.slice(0, limit).map((c) => cardRow(k, c))
			};
		}
	);

	k.tool(
		'org_payments',
		'Payments sent',
		'ACH transfers, checks, wires and other payments an organization sent, newest first, including ones that were rejected or never reached the ledger. Also lists other records that never became a transaction (bounced check deposits, rejected transfers...).',
		z.object({ org: ORG, limit: z.number().int().min(1).max(200).default(25) }),
		async ({ org: arg, limit }) => {
			const org = await orgArg(arg);
			const [{ payments, paymentTotal }, { offLedger }] = await Promise.all([orgPayments(org.id), orgRecords(org.id)]);
			return {
				org: orgRef(k, org),
				total: paymentTotal,
				payments: payments.slice(0, limit).map((p) =>
					compact({ kind: p.kind, to: p.name, purpose: p.purpose, status: p.status, amount_usd: usd(p.amount_cents), date: day(p.created_at), transaction: p.txn_id, url: txnLink(k, p.txn_id) })
				),
				not_on_ledger: offLedger.slice(0, limit).map((r) =>
					compact({ id: r.id, kind: r.kind, status: r.status, name: r.name, amount_usd: usd(r.amount_cents), date: day(r.happened_at), other_org: r.other_slug })
				)
			};
		}
	);

	k.tool(
		'org_members',
		'Team',
		'The people on an organization\'s HCB team.',
		z.object({ org: ORG }),
		async ({ org: arg }) => {
			const org = await orgArg(arg);
			const members = await orgMembers(org.id);
			return {
				org: orgRef(k, org),
				members: members.map((m) => compact({ id: m.id, name: m.full_name, hcb_staff: m.admin || m.auditor, url: k.link(`/user/${m.id}`) }))
			};
		}
	);

	k.tool(
		'org_activity',
		'Recent activity',
		'What happened at an organization lately, newest first: card transactions, donations, transfers, comments, team invites...',
		z.object({ org: ORG, limit: z.number().int().min(1).max(100).default(30) }),
		async ({ org: arg, limit }) => {
			const org = await orgArg(arg);
			return { org: orgRef(k, org), rows: (await activityFor({ org: org.id }, limit)).map((a) => activityRow(k, a)) };
		}
	);
}

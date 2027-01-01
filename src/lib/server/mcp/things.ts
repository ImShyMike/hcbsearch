// Single things: a transaction with everything linked to it, a card grant, and a person.
import * as z from 'zod';
import { sql } from '../db.ts';
import { loadTxn } from '../txn.ts';
import { search } from '../search.ts';
import { activityFor, userCards, userGrants } from '../records.ts';
import { findUser, userOrgs, userTotals } from '../users.ts';
import { hcbTxnUrl } from '../../format.ts';
import { card, grant } from '../subject.ts';
import { cardSpending, grantSpending } from '../spending.ts';
import { privateOrg } from '../private.ts';
import { compact, day, merchantLink, Miss, orgRef, txnLink, usd, type Kit } from './kit.ts';
import { txnRow } from './find.ts';
import { activityRow, cardRow, grantRow } from './org.ts';

export function registerThings(k: Kit) {
	k.tool(
		'get_transaction',
		'Get a transaction',
		'One transaction with everything linked to it: HCB\'s records for it (donation, invoice, transfer, card...), the other side of a transfer, the card grant or payment behind it, the merchant of a card transaction, and its activity.',
		z.object({ id: z.string().trim().regex(/^txn_[A-Za-z0-9]+$/, 'A txn_ ID; use resolve for other IDs and links') }),
		async ({ id }) => {
			const d = await loadTxn(id);
			if (!d) throw new Miss(`No transaction ${id} here. It may be on an organization with transparency mode off, or too new to show up yet.`);
			const t = d.txn;
			return compact({
				id: t.id,
				date: t.date,
				amount_usd: usd(t.amount_cents),
				memo: t.memo,
				type: t.type,
				status: t.status,
				pending: t.pending,
				org: orgRef(k, { slug: t.org_slug, name: t.org_name }),
				person: t.user_name,
				user_id: t.user_id,
				to: t.beneficiary,
				from: t.anonymous ? 'Anonymous' : t.donor,
				counterparty_org: t.counterparty_slug ? orgRef(k, { slug: t.counterparty_slug, name: t.counterparty_name ?? t.counterparty_slug }) : null,
				private_org: t.private_slug ? { name: t.private_name ?? t.private_slug, slug: t.private_slug, url: k.link(`/private/${t.private_slug}`) } : null,
				other_side: d.other && { id: d.other.id, org: d.other.org_name, memo: d.other.memo, url: k.link(`/txn/${d.other.id}`) },
				card: t.card_id && { id: t.card_id, url: k.link(`/card/${t.card_id}`) },
				merchant: d.merchant && { name: d.merchant, url: merchantLink(k, d.merchant) },
				local_amount: t.local_currency && t.local_amount_cents !== null ? `${(t.local_amount_cents / 100).toFixed(2)} ${t.local_currency}` : null,
				tags: t.tags,
				category: t.category_label,
				receipts: t.receipt_count,
				missing_receipt: t.receipts_missing,
				comments: t.comment_count,
				occurred_at: t.occurred_at,
				first_seen_at: t.first_seen_at,
				removed_by_hcb_at: t.deleted_at,
				feed_only: t.source === 'feed',
				card_grant: d.grant &&
					compact({
						id: d.grant.id,
						status: d.grant.status,
						recipient: d.grant.recipient,
						purpose: d.grant.purpose,
						amount_usd: usd(d.grant.amount_cents),
						balance_usd: usd(d.grant.balance_cents),
						funded_by: d.grant.funding_txn_id,
						returned_by: d.grant.return_txn_id
					}),
				payment: d.payment && compact({ status: d.payment.status, to: d.payment.name, purpose: d.payment.purpose, created_at: day(d.payment.created_at) }),
				records: d.records.map((r) =>
					compact({ id: r.id, kind: r.kind, status: r.status, name: r.name, amount_usd: usd(r.amount_cents), date: day(r.happened_at), org: r.org_slug, other_org: r.other_slug })
				),
				activity: d.activity.map((a) => activityRow(k, a)),
				url: k.link(`/txn/${t.id}`),
				hcb_url: hcbTxnUrl(t.id)
			});
		}
	);

	k.tool(
		'get_card_grant',
		'Get a card grant',
		'One card grant, as on its page: who it went to, for what, how much was given, spent, came back and is left, the transactions that funded and returned it, spending per month or week, where it was spent, and its spending rows, newest first. Spent is only known once the grant\'s spending page has been read.',
		z.object({ id: z.string().trim().min(1).max(80).describe('The ID in its HCB link, as card grant tools give it'), limit: z.number().int().min(1).max(1000).default(50) }),
		async ({ id, limit }) => {
			const [g, spent] = await Promise.all([grant(id), grantSpending(id)]);
			if (!g) throw new Miss(`No card grant ${id} here. Find one with search_card_grants or org_grants.`);
			return compact({
				id: g.id,
				org: orgRef(k, { slug: g.org_slug, name: g.org_name }),
				recipient: g.user_name ?? g.recipient,
				user_id: g.user_id,
				purpose: g.purpose,
				status: g.status,
				created_at: day(g.created_at),
				given_usd: usd(g.amount),
				spent_usd: g.spending_fetched ? usd(g.amount - g.back - g.balance) : null,
				came_back_usd: g.back ? usd(g.back) : null,
				left_usd: usd(g.balance),
				card: g.card_id && { id: g.card_id, url: k.link(`/card/${g.card_id}`) },
				funded_by: g.funding_txn_id,
				returned_by: g.return_txn_id,
				unit: spent.unit,
				spent_per_period: spent.months.slice(-24).map((p) => ({ period: p.month, spent_usd: usd(p.outflow) })),
				top_merchants: spent.merchants.map((m) => ({ name: m.name, swipes: m.swipes, spent_usd: usd(m.spent) })),
				spending_rows: spent.items.length,
				spending: spent.items.slice(0, limit).map((i) =>
					compact({
						at: i.at,
						kind: i.kind,
						memo: i.memo,
						amount_usd: usd(i.amount_cents),
						status: i.status,
						receipts: i.receipt_count,
						missing_receipt: i.receipts_missing,
						comments: i.comment_count,
						transaction: i.txn_id,
						url: txnLink(k, i.txn_id)
					})
				),
				url: k.link(`/grant/${g.id}`)
			});
		}
	);

	k.tool(
		'get_card',
		'Get a card',
		'One card by its crd_ ID: whose it is, its organization and status, how much was spent on it, spending per month or week, where it was spent, and its newest transactions. A card that belongs to a card grant names the grant (get_card_grant has its spending).',
		z.object({
			id: z.string().trim().regex(/^crd_[A-Za-z0-9]+$/, 'A crd_ ID; find one with search_cards or org_cards'),
			limit: z.number().int().min(1).max(50).default(10)
		}),
		async ({ id, limit }) => {
			const [c, spent, recent] = await Promise.all([
				card(id),
				cardSpending(id),
				search({ q: '', sort: 'date', dir: 'desc', page: 1, size: limit }, [sql`t.card_id = ${id}`])
			]);
			if (!c) {
				if (recent.totals.count) throw new Miss(`Card ${id} isn't listed here, but it has transactions: search_transactions with card:${id}.`);
				throw new Miss(`No card ${id} here. It may be on an organization with transparency mode off.`);
			}
			return compact({
				id: c.id,
				name: c.name,
				type: c.type,
				status: c.status,
				holder: c.user_name,
				user_id: c.user_id,
				org: c.org_slug ? orgRef(k, { slug: c.org_slug, name: c.org_name ?? c.org_slug }) : null,
				issued_at: day(c.issued_at),
				spent_usd: usd(c.spent),
				card_grant: c.grant_id && { id: c.grant_id, url: k.link(`/grant/${c.grant_id}`) },
				unit: spent.unit,
				spent_per_period: spent.months.slice(-24).map((p) => ({ period: p.month, spent_usd: usd(p.outflow) })),
				top_merchants: spent.merchants.map((m) => ({ name: m.name, swipes: m.swipes, spent_usd: usd(m.spent), url: merchantLink(k, m.name) })),
				transactions: recent.totals.count,
				newest_transactions: recent.rows.map((r) => txnRow(k, r)),
				url: k.link(`/card/${c.id}`)
			});
		}
	);

	k.tool(
		'get_private_org',
		'A private organization',
		'An organization with transparency mode off on HCB, so its finances aren\'t public, known here only from transfers with public organizations: what it received from and sent to them, per month or week, and which ones. Only takes a private_slug from search or search_orgs, never a guessed name or an HCB slug.',
		z.object({ slug: z.string().trim().min(1).max(200).describe('As in /private/<slug>') }),
		async ({ slug }) => {
			const p = await privateOrg(slug.replace(/^.*\/private\//, ''));
			if (!p) throw new Miss(`No private organization "${slug}" here. If it used to be public, get_org may have an old copy. Otherwise say it's private and its balance isn't public.`);
			return {
				name: p.org.name,
				slug: p.org.slug,
				transfers: p.org.transfers,
				received_usd: usd(p.org.received),
				sent_usd: usd(p.org.sent),
				first_transfer: p.org.first_date,
				last_transfer: p.org.last_date,
				unit: p.unit,
				per_period: p.months.slice(-24).map((m) => ({ period: m.month, received_usd: usd(m.inflow), sent_usd: usd(m.outflow) })),
				public_partners: p.partners.map((o) => ({ ...orgRef(k, o), transfers: o.transfers, received_from_usd: usd(o.received), sent_to_usd: usd(o.sent) })),
				transactions_url: k.link(`/private/${p.org.slug}`),
				url: k.link(`/private/${p.org.slug}`)
			};
		}
	);

	k.tool(
		'get_user',
		'Get a person',
		'One person on public HCB organizations, by usr_ ID (find it with search_users): their organizations and the ones they created, how much they spent, their cards and card grants, and their newest transactions and activity.',
		z.object({ id: z.string().trim().regex(/^usr_[A-Za-z0-9]+$/, 'A usr_ ID; find one with search_users') }),
		async ({ id }) => {
			const user = await findUser(id);
			if (!user) throw new Miss(`No person ${id} here.`);
			const [orgs, totals, cards, grants, recent, activity] = await Promise.all([
				userOrgs(id),
				userTotals(id),
				userCards(id),
				userGrants(id),
				search({ q: '', sort: 'date', dir: 'desc', page: 1, size: 10 }, [sql`t.user_id = ${id}`]),
				activityFor({ user: id }, 10)
			]);
			return compact({
				id: user.id,
				name: user.full_name,
				hcb_staff: user.admin || user.auditor,
				orgs: orgs.filter((o) => o.member).map((o) => orgRef(k, o)),
				created_orgs: orgs.filter((o) => o.created).map((o) => orgRef(k, o)),
				transactions: totals.txns,
				spent_usd: usd(totals.spent),
				cards_total: cards.length,
				cards: cards.slice(0, 10).map((c) => cardRow(k, c)),
				card_grants_total: grants.length,
				card_grants: grants.slice(0, 10).map((g) => grantRow(k, g)),
				newest_transactions: recent.rows.map((r) => txnRow(k, r)),
				activity: activity.map((a) => activityRow(k, a)),
				url: k.link(`/user/${user.id}`)
			});
		}
	);
}

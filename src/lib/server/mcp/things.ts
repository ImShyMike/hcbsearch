// Single things: a transaction with everything linked to it, a card grant, and a person.
import * as z from 'zod';
import { sql } from '../db.ts';
import { loadTxn } from '../txn.ts';
import { search } from '../search.ts';
import { activityFor, userCards, userGrants } from '../records.ts';
import { findUser, userOrgs, userTotals } from '../users.ts';
import { hcbTxnUrl } from '../../format.ts';
import { compact, day, Miss, orgRef, usd, type Kit } from './kit.ts';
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
			if (!d) throw new Miss(`No transaction ${id} here. It may be on a private organization, or not crawled yet.`);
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
				other_side: d.other && { id: d.other.id, org: d.other.org_name, memo: d.other.memo, url: k.link(`/txn/${d.other.id}`) },
				card: t.card_id,
				merchant: d.merchant && { name: d.merchant, url: k.link(`/merchant/${encodeURIComponent(d.merchant)}`) },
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
		'One card grant: who it went to, for what, how much is left, the transactions that funded and returned it, and its spending, newest first.',
		z.object({ id: z.string().trim().min(1).max(80).describe('The ID in its HCB link, as card grant tools give it'), limit: z.number().int().min(1).max(200).default(50) }),
		async ({ id, limit }) => {
			const [g] = await sql<
				{
					id: string;
					status: string | null;
					recipient: string | null;
					user_name: string | null;
					user_id: string | null;
					purpose: string | null;
					amount_cents: number;
					balance_cents: number;
					created_at: Date;
					funding_txn_id: string | null;
					return_txn_id: string | null;
					slug: string;
					name: string;
				}[]
			>`
				select g.id, g.status, g.recipient, u.full_name as user_name, g.user_id, g.purpose, g.amount_cents::float8 as amount_cents,
					g.balance_cents::float8 as balance_cents, g.created_at, g.funding_txn_id, g.return_txn_id, o.slug, o.name
				from card_grants g join orgs o on o.id = g.org_id left join users u on u.id = g.user_id
				where g.id = ${id}
			`;
			if (!g) throw new Miss(`No card grant ${id} here. Find one with search_card_grants or org_grants.`);
			const [items, [sums]] = await Promise.all([
				sql<{ at: Date; kind: string | null; memo: string | null; amount_cents: number; txn_id: string | null; declined: boolean | null }[]>`
					select at, kind, memo, amount_cents::float8 as amount_cents, txn_id, declined from card_grant_items
					where grant_id = ${id} order by at desc, n desc limit ${limit}
				`,
				sql<{ n: number; spent: number }[]>`
					select count(*)::int as n, coalesce(-sum(amount_cents) filter (where kind is distinct from 'Card grant'), 0)::float8 as spent
					from card_grant_items where grant_id = ${id}
				`
			]);
			return compact({
				id: g.id,
				org: orgRef(k, { slug: g.slug, name: g.name }),
				recipient: g.user_name ?? g.recipient,
				user_id: g.user_id,
				purpose: g.purpose,
				status: g.status,
				amount_usd: usd(g.amount_cents),
				balance_usd: usd(g.balance_cents),
				created_at: day(g.created_at),
				funded_by: g.funding_txn_id,
				returned_by: g.return_txn_id,
				spending_rows: sums.n,
				spent_usd: usd(sums.spent),
				spending: items.map((i) => compact({ at: i.at, kind: i.kind, memo: i.memo, amount_usd: usd(i.amount_cents), declined: i.declined || null, transaction: i.txn_id })),
				url: k.link(`/grant/${g.id}`)
			});
		}
	);

	k.tool(
		'get_user',
		'Get a person',
		'One person on public HCB organizations, by usr_ ID (find it with search_users): their organizations, how much they spent, their cards and card grants, and their newest transactions and activity.',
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
				orgs: orgs.map((o) => orgRef(k, o)),
				transactions: totals.txns,
				spent_usd: usd(totals.spent),
				cards: cards.slice(0, 10).map(cardRow),
				card_grants: grants.slice(0, 10).map((g) => grantRow(k, g)),
				newest_transactions: recent.rows.map((r) => txnRow(k, r)),
				activity: activity.map((a) => activityRow(k, a)),
				url: k.link(`/user/${user.id}`)
			});
		}
	);
}

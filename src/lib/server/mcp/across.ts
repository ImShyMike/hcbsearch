// Across organizations: money between them, side by side figures, rankings, merchants, totals and the live feed.
import * as z from 'zod';
import { sql } from '../db.ts';
import { transferEdges } from '../transfers.ts';
import { orgCashflow, orgTxnCount } from '../orgs.ts';
import { merchant } from '../merchants.ts';
import { IN_TYPES, OUT_TYPES, siteStats } from '../stats.ts';
import { RANK_BY, rankOrgs, usesDates } from '../rankings.ts';
import { cursorOf, feedRows, parseCursor } from '../feed.ts';
import { ACTIVITY_GROUPS, activityLabel, type ActivityGroup } from '../../activity.ts';
import { parseDateRange } from '../../search/query.ts';
import { compact, dayRow, flowRow, merchantLink, Miss, orgArg, orgHead, orgRef, txnLink, usd, type Kit } from './kit.ts';

const ORG = z.string().trim().min(1).max(300).describe('Slug, org_ ID, HCB link or exact name');
const DATE = z.string().trim().max(10).describe('A year (2025), month (2025-06) or day (2025-06-01)');

function dateBound(v: string | undefined, end: 'start' | 'end') {
	if (!v) return null;
	const r = parseDateRange(v);
	if (!r) throw new Miss(`"${v}" isn't a date. Use a year (2025), a month (2025-06) or a day (2025-06-01).`);
	return end === 'start' ? r.start : r.end;
}

export function registerAcross(k: Kit) {
	k.tool(
		'money_flow',
		'Money between organizations',
		'HCB transfers between public organizations. Without org: the biggest amounts one organization sent another, across every pair. With one org: who sent it money and who it sent money to, biggest first. With two: the totals each way and their transfers. A transfer shows on both ledgers, so each direction counts the larger of the two sides instead of adding them.',
		z.object({
			org: ORG.optional().describe('Leave out for the biggest transfers between any two organizations'),
			other_org: ORG.optional(),
			limit: z.number().int().min(1).max(100).default(20)
		}),
		async ({ org: arg, other_org, limit }) => {
			if (!arg && other_org) throw new Miss('Pass org too, to see the transfers between the two.');
			const org = arg ? await orgArg(arg) : null;
			const other = other_org ? await orgArg(other_org) : null;
			if (org && other?.id === org.id) throw new Miss('Those are the same organization.');
			const all = await transferEdges(!org ? [] : other ? [org.id, other.id] : [org.id]);
			// Across every pair, only the biggest need names.
			const edges = org ? all : [...all].sort((a, b) => b.amount - a.amount).slice(0, limit);
			const ids = [...new Set(edges.flatMap((e) => [e.source, e.target]))];
			const names = new Map(
				(await sql<{ id: string; slug: string; name: string }[]>`select id, slug, name from orgs where id = any(${ids})`).map((o) => [o.id, o])
			);
			const side = (id: string) => {
				const o = names.get(id);
				return o ? orgRef(k, o) : { id };
			};
			if (!org) {
				return {
					pairs: all.length,
					total_usd: usd(all.reduce((n, e) => n + e.amount, 0)),
					transfers: all.reduce((n, e) => n + e.count, 0),
					biggest: edges.map((e) => ({ from: side(e.source), to: side(e.target), amount_usd: usd(e.amount), transfers: e.count })),
					url: k.link('/transfers')
				};
			}
			if (other) {
				const out = edges.find((e) => e.source === org.id && e.target === other.id);
				const back = edges.find((e) => e.source === other.id && e.target === org.id);
				// Both ledgers, the sender's side first, one row per transfer.
				const transfers = await sql<{ id: string; date: string | null; amount_cents: number; memo: string | null; org_slug: string; linked_id: string | null }[]>`
					select distinct on (coalesce(t.linked_id, t.id)) t.id, t.date::text, t.amount_cents::float8 as amount_cents, t.memo, o.slug as org_slug, t.linked_id
					from transactions t join orgs o on o.id = t.org_id
					where t.source = 'ledger' and t.deleted_at is null and t.type = 'transfer'
						and ((t.org_id = ${org.id} and t.counterparty_org_id = ${other.id}) or (t.org_id = ${other.id} and t.counterparty_org_id = ${org.id}))
					order by coalesce(t.linked_id, t.id), t.amount_cents < 0 desc
				`;
				const rows = [...transfers].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, limit);
				return {
					org: orgRef(k, org),
					other_org: orgRef(k, other),
					sent_usd: usd(out?.amount ?? 0),
					sent_count: out?.count ?? 0,
					received_usd: usd(back?.amount ?? 0),
					received_count: back?.count ?? 0,
					transfers: rows.map((t) => {
						const sentByOrg = (t.org_slug === org.slug) === t.amount_cents < 0;
						return compact({ id: t.id, date: t.date, direction: sentByOrg ? 'sent' : 'received', amount_usd: usd(Math.abs(t.amount_cents)), memo: t.memo, url: k.link(`/txn/${t.id}`) });
					})
				};
			}
			const sent = edges.filter((e) => e.source === org.id).sort((a, b) => b.amount - a.amount);
			const received = edges.filter((e) => e.target === org.id).sort((a, b) => b.amount - a.amount);
			const total = (list: typeof edges) => usd(list.reduce((n, e) => n + e.amount, 0));
			return {
				org: orgRef(k, org),
				received_usd: total(received),
				received_from: received.slice(0, limit).map((e) => ({ ...side(e.source), amount_usd: usd(e.amount), transfers: e.count })),
				received_from_total: received.length,
				sent_usd: total(sent),
				sent_to: sent.slice(0, limit).map((e) => ({ ...side(e.target), amount_usd: usd(e.amount), transfers: e.count })),
				sent_to_total: sent.length
			};
		}
	);

	k.tool(
		'compare_orgs',
		'Compare organizations',
		'Two to 25 organizations side by side: figures plus money in and out per year, worked out the same way as org_cashflow. combined adds them up as one group with the transfers between them taken out, so each dollar counts once: use in_from_outside_usd for how much money went through a set of organizations, such as every organization one person is on.',
		z.object({
			orgs: z.array(ORG).min(2).max(25).describe('Two to 25 organizations, each by slug (as in hcb.hackclub.com/<slug>), org_ ID, HCB link or exact name')
		}),
		async ({ orgs: args }) => {
			const found = await Promise.all(args.map(orgArg));
			const orgs = [...new Map(found.map((o) => [o.id, o])).values()];
			const ids = orgs.map((o) => o.id);
			// Ledger rows as org_cashflow counts them. A transfer from one of these orgs to another is inside the group.
			const [all] = await sql<{ transactions: number; inn: number; out: number; inside_in: number; inside_out: number; held: number }[]>`
				with t as (
					select t.amount_cents, coalesce(t.type = 'transfer' and t.counterparty_org_id = any(${ids}), false) as inside
					from transactions t
					where t.org_id = any(${ids}) and t.source = 'ledger' and t.deleted_at is null and t.date is not null
				)
				select count(*)::int as transactions,
					coalesce(sum(amount_cents) filter (where amount_cents > 0 and not inside), 0)::float8 as inn,
					coalesce(-sum(amount_cents) filter (where amount_cents < 0 and not inside), 0)::float8 as out,
					coalesce(sum(amount_cents) filter (where amount_cents > 0 and inside), 0)::float8 as inside_in,
					coalesce(-sum(amount_cents) filter (where amount_cents < 0 and inside), 0)::float8 as inside_out,
					(select coalesce(sum(balance_cents), 0) from orgs where id = any(${ids}))::float8 as held
				from t
			`;
			return {
				combined: {
					organizations: orgs.length,
					transactions: all.transactions,
					in_from_outside_usd: usd(all.inn),
					out_to_outside_usd: usd(all.out),
					// Each transfer shows on both ledgers, so the larger side, in case one wasn't read.
					moved_between_them_usd: usd(Math.max(all.inside_in, all.inside_out)),
					balance_now_usd: usd(all.held)
				},
				orgs: await Promise.all(
					orgs.map(async (org) => {
						const [{ months }, txns] = await Promise.all([orgCashflow(org), orgTxnCount(org.id)]);
						const years = new Map<string, { in: number; out: number }>();
						for (const m of months) {
							const y = years.get(m.month.slice(0, 4)) ?? { in: 0, out: 0 };
							y.in += m.inflow;
							y.out += m.outflow;
							years.set(m.month.slice(0, 4), y);
						}
						const { description: _description, ...head } = orgHead(k, org);
						return {
							...head,
							transactions: txns,
							per_year: [...years].map(([year, v]) => ({ year, in_usd: usd(v.in), out_usd: usd(v.out) }))
						};
					})
				)
			};
		}
	);

	k.tool(
		'leaderboard',
		'Top organizations',
		`Ranks organizations, optionally within dates, a category or a country. by: donations_and_invoices (money from ${IN_TYPES.join(', ')} only), spent (${OUT_TYPES.join(', ')}), transactions, balance (today's), or total_raised (HCB's own all-time figure, which also counts bank deposits and transfers in; ignores dates). Transfers between organizations count as neither donations nor spending. Ranks organizations only, never people.`,
		z.object({
			by: z.enum(RANK_BY),
			after: DATE.optional(),
			before: DATE.optional(),
			category: z.string().max(60).optional(),
			country: z.string().max(60).optional(),
			limit: z.number().int().min(1).max(50).default(10)
		}),
		async ({ by, after, before, category, country, limit }) => {
			const from = dateBound(after, 'start');
			const to = dateBound(before, 'end');
			const rows = await rankOrgs({ by, from, to, category, country, limit });
			return {
				by,
				from: usesDates(by) ? from : null,
				to: usesDates(by) ? to : null,
				rows: rows.map((r, i) =>
					compact({
						rank: i + 1,
						...orgRef(k, r),
						category: r.category,
						country: r.country,
						[by === 'transactions' ? 'transactions' : `${by}_usd`]: by === 'transactions' ? r.value : usd(r.value)
					})
				)
			};
		}
	);

	k.tool(
		'merchant',
		'A merchant',
		'Card spending at one merchant (every spelling of its name, or exact=true for one spelling): totals, the organizations spending most there, the biggest card transactions, spending per month and the spellings seen. For each transaction, use search_transactions with merchant:.',
		z.object({ name: z.string().trim().min(1).max(200), exact: z.boolean().default(false), periods: z.number().int().min(1).max(120).default(24) }),
		async ({ name, exact, periods }) => {
			const m = await merchant(name, exact);
			if (!m) throw new Miss(`No card transactions at "${name}". Try search_merchants.`);
			return {
				name: m.summary.name,
				swipes: m.summary.swipes,
				spent_usd: usd(m.summary.spent),
				orgs: m.summary.orgs,
				first_swipe: m.summary.first,
				url: merchantLink(k, name, exact),
				top_orgs: m.orgs.map((o) => ({ ...orgRef(k, o), swipes: o.swipes, spent_usd: usd(o.spent), last_swipe: o.last })),
				biggest_swipes: m.biggest.map((s) => compact({ id: s.id, date: s.date, amount_usd: usd(s.amount_cents), org: s.org_slug, person: s.user_name, url: txnLink(k, s.id) })),
				unit: m.unit,
				spent_per_period: m.months.slice(-periods).map((p) => ({ period: p.month, spent_usd: usd(p.outflow) })),
				spellings: m.spellings.slice(0, 10).map((s) => ({ name: s.name, swipes: s.swipes }))
			};
		}
	);

	k.tool(
		'list_tags',
		'Tags and categories',
		'The tags and spending categories on transactions, most used first, to use as tag: and category: in search_transactions. Pass org for one organization\'s; without it, the most used across organizations. Tags are each organization\'s own labels. Categories come from HCB\'s CSV export, which only covers smaller organizations.',
		z.object({ org: ORG.optional(), limit: z.number().int().min(1).max(200).default(50) }),
		async ({ org: arg, limit }) => {
			const org = arg ? await orgArg(arg) : null;
			const scope = org ? sql`t.org_id = ${org.id}` : sql`true`;
			const [tags, categories] = await Promise.all([
				sql<{ tag: string; txns: number; orgs: number }[]>`
					select tag, count(*)::int as txns, count(distinct t.org_id)::int as orgs
					from transactions t, unnest(t.tags) tag
					where ${scope} and t.deleted_at is null and not t.ledger_dup and not t.never_settled
					group by tag order by txns desc, tag limit ${limit}
				`,
				sql<{ slug: string; label: string | null; txns: number; orgs: number }[]>`
					select t.category_slug as slug, min(t.category_label) as label, count(*)::int as txns, count(distinct t.org_id)::int as orgs
					from transactions t
					where ${scope} and t.category_slug is not null and t.deleted_at is null and not t.ledger_dup and not t.never_settled
					group by t.category_slug order by txns desc, slug limit ${limit}
				`
			]);
			const search = (filter: string, value: string) =>
				k.link(`/?q=${encodeURIComponent(`${org ? `org:${org.slug} ` : ''}${filter}:${/[\s"]/.test(value) ? `"${value.replace(/"/g, '')}"` : value}`)}`);
			return {
				...(org ? { org: orgRef(k, org) } : {}),
				tags: tags.map((t) => ({ tag: t.tag, transactions: t.txns, ...(org ? {} : { organizations: t.orgs }), url: search('tag', t.tag) })),
				categories: categories.map((c) => ({ category: c.slug, label: c.label, transactions: c.txns, ...(org ? {} : { organizations: c.orgs }), url: search('category', c.slug) }))
			};
		}
	);

	k.tool(
		'stats',
		'Totals across HCB',
		`Totals across every public organization, the same as the stats page: money in and out by kind, per year, the biggest balances, organizations per category and per country (with what they raised), and card grants by status. With per_day, also transactions and money in and out for each day of the last year.
Money in and out leave out transfers between public organizations and HCB moving money between its own bank accounts, so money in minus money out comes close to what organizations hold. Per year, donations_and_invoices (${IN_TYPES.join(', ')}) and spending (${OUT_TYPES.join(', ')}) are the narrower figures that leaderboard ranks by.`,
		z.object({ per_day: z.boolean().default(false) }),
		async ({ per_day }) => {
			const s = await siteStats();
			return compact({
				organizations: s.totals.orgs,
				total_balance_usd: usd(s.totals.balance),
				transactions: s.totals.txns,
				first_transaction: s.totals.first,
				money_in: s.flows.in.map(flowRow),
				money_out: s.flows.out.map(flowRow),
				per_year: s.years.map((y) => ({
					year: y.year,
					money_in_usd: usd(y.moneyIn),
					money_out_usd: usd(y.moneyOut),
					donations_and_invoices_usd: usd(y.inflow),
					spending_usd: usd(y.outflow),
					transactions: y.n
				})),
				biggest_balances: s.top.map((o) => ({ ...orgRef(k, o), balance_usd: usd(o.balance) })),
				categories: s.categories.map((c) => ({ category: c.category, orgs: c.n, balance_usd: usd(c.balance) })),
				countries: s.map.map((c) => ({ country: c.name, code: c.code, orgs: c.orgs, total_raised_usd: usd(c.raised) })),
				card_grants: s.grants.map((g) => ({ status: g.status, count: g.n, given_usd: usd(g.given), returned_usd: usd(g.back), unspent_usd: usd(g.balance) })),
				per_day: per_day ? s.days.days.map(dayRow) : null,
				worked_out_at: s.at,
				url: k.link('/stats')
			});
		}
	);

	const kinds = Object.keys(ACTIVITY_GROUPS) as [ActivityGroup, ...ActivityGroup[]];
	k.tool(
		'feed',
		'Live activity',
		`What just happened across all public organizations, newest first. Kinds: ${kinds.map((g) => `${g} (${ACTIVITY_GROUPS[g].label})`).join(', ')}. Pass next_cursor back as before to page.`,
		z.object({ kind: z.enum(kinds).optional(), before: z.string().max(100).optional(), limit: z.number().int().min(1).max(100).default(30) }),
		async ({ kind, before, limit }) => {
			const cursor = before ? parseCursor(before) : null;
			if (before && !cursor) throw new Miss('That cursor is not one this tool gave out.');
			const rows = await feedRows({ kind: kind ?? null, before: cursor, limit: limit + 1 });
			const page = rows.slice(0, limit);
			return {
				rows: page.map((a) =>
					compact({
						at: a.created_at,
						what: activityLabel(a.key),
						org: a.org_slug,
						person: a.user_name,
						transaction: a.txn_id,
						memo: a.txn_memo,
						amount_usd: usd(a.amount_cents),
						url: a.txn_id ? k.link(`/txn/${a.txn_id}`) : a.org_slug ? k.link(`/org/${a.org_slug}`) : null
					})
				),
				next_cursor: rows.length > limit && page.length ? cursorOf(page[page.length - 1]) : null
			};
		}
	);

	k.tool(
		'data_freshness',
		'How fresh the data is',
		'When the data was last read from HCB: how long ago balances and ledgers were read, and the newest activity seen. get_org gives the times for one organization.',
		z.object({}),
		async () => {
			const [row] = await sql<
				{ orgs: number; checked: number; median_s: number | null; balance_median_s: number | null; oldest: Date | null; newest_activity: Date | null; txns: number }[]
			>`
				select count(*) filter (where not stale)::int as orgs,
					count(*) filter (where not stale and txn_crawled_at is not null)::int as checked,
					percentile_cont(0.5) within group (order by extract(epoch from now() - txn_crawled_at))
						filter (where not stale and txn_crawled_at is not null) as median_s,
					min(txn_crawled_at) filter (where not stale) as oldest,
					percentile_cont(0.5) within group (order by extract(epoch from now() - greatest(last_seen_at, last_activity_at)))
						filter (where not stale) as balance_median_s,
					(select max(created_at) from activities) as newest_activity,
					(select count(*)::int from transactions where deleted_at is null and source = 'ledger') as txns
				from orgs
			`;
			return {
				public_orgs: row.orgs,
				orgs_with_ledger_read: row.checked,
				ledger_transactions: row.txns,
				median_hours_since_balance_read: row.balance_median_s === null ? null : Math.round(row.balance_median_s / 360) / 10,
				median_hours_since_ledger_read: row.median_s === null ? null : Math.round(row.median_s / 360) / 10,
				oldest_ledger_read: row.oldest,
				newest_activity_seen: row.newest_activity,
				now: new Date()
			};
		}
	);
}

import type { Fragment, TransactionSql } from 'postgres';
import { sql } from '../src/lib/server/db';
import { changed, whenChanged } from './changes';
import type { CardGrantRow, GrantItemRow, PaymentRow } from './html';
import { pairByTime, pairGrantsToCards } from './match';
import {
	activityRow,
	exportRows,
	objectRow,
	objectUsers,
	orgRow,
	userRow,
	transactionRow,
	transactionUsers,
	type ApiActivity,
	type ApiObject,
	type ApiOrg,
	type ApiTransaction,
	type ApiUser
} from './normalize';
import { merchantKey, merchantName } from '../src/lib/merchant-name';

// Sorted by id so concurrent upserts lock shared rows (users, mostly) in the
// same order, which keeps Postgres from deadlocking.
function dedupe<T extends { id: string }>(items: T[]): T[] {
	return [...new Map(items.map((i) => [i.id, i])).values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Retries a statement that lost a deadlock (40P01) a few times. */
export async function retryDeadlock<T>(fn: () => Promise<T>): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await fn();
		} catch (err) {
			if ((err as { code?: string }).code !== '40P01' || attempt >= 4) throw err;
			await new Promise((r) => setTimeout(r, 100 + Math.random() * 400));
		}
	}
}

export async function upsertUsers(users: ApiUser[]) {
	const rows = dedupe(users.filter((u) => u?.id)).map(userRow);
	if (!rows.length) return;
	await retryDeadlock(() => sql`
		insert into users ${sql(rows)}
		on conflict (id) do update set
			full_name = excluded.full_name,
			photo = excluded.photo,
			admin = excluded.admin,
			auditor = excluded.auditor,
			last_seen_at = now()
	`);
}

export async function upsertOrgs(orgs: ApiOrg[], listed = true) {
	const rows = dedupe(orgs).map((o) => orgRow(o, listed));
	if (!rows.length) return;
	const stored = await retryDeadlock(() => sql<{ renamed: boolean }[]>`
		insert into orgs ${sql(rows)}
		on conflict (id) do update set
			slug = excluded.slug,
			name = excluded.name,
			category = excluded.category,
			website = excluded.website,
			logo = excluded.logo,
			transparent = excluded.transparent,
			demo_mode = excluded.demo_mode,
			frozen = excluded.frozen,
			balance_cents = excluded.balance_cents,
			fee_balance_cents = excluded.fee_balance_cents,
			incoming_balance_cents = excluded.incoming_balance_cents,
			total_raised_cents = excluded.total_raised_cents,
			created_at = excluded.created_at,
			raw = excluded.raw,
			listed = excluded.listed,
			last_seen_at = now(),
			stale = false
		returning old.name is distinct from new.name as renamed
	`);
	changed('orgs', stored.some((o) => o.renamed));

	await upsertUsers(orgs.flatMap((o) => o.users ?? []));
	const members = orgs.flatMap((o) => (o.users ?? []).map((u) => ({ org_id: o.id, user_id: u.id })))
		.sort((a, b) => (a.org_id + a.user_id < b.org_id + b.user_id ? -1 : 1));
	if (members.length) {
		await retryDeadlock(() => sql`
			insert into org_members ${sql(members)}
			on conflict (org_id, user_id) do update set last_seen_at = now()
		`);
	}
}

export async function upsertTransactions(txns: ApiTransaction[], ledgerOrgId: string) {
	if (!txns.length) return;
	await upsertUsers(txns.flatMap(transactionUsers));
	const rows = dedupe(txns.map((t) => transactionRow(t, ledgerOrgId)));
	const stored = await retryDeadlock(() => sql<{ differs: boolean }[]>`
		insert into transactions ${sql(rows)}
		on conflict (id) do update set
			org_id = excluded.org_id,
			date = excluded.date,
			amount_cents = excluded.amount_cents,
			memo = excluded.memo,
			type = excluded.type,
			pending = excluded.pending,
			merchant = excluded.merchant,
			merchant_key = excluded.merchant_key,
			user_id = excluded.user_id,
			user_name = excluded.user_name,
			-- Transfer counterparties come from linkTransfers(), not the API, so keep them.
			-- So do check and PayPal recipients, which come from storePayments().
			beneficiary = case when excluded.type in ('transfer', 'check', 'paypal_transfer')
				then coalesce(excluded.beneficiary, transactions.beneficiary) else excluded.beneficiary end,
			donor = case when excluded.type = 'transfer'
				then coalesce(excluded.donor, transactions.donor) else excluded.donor end,
			counterparty_org_id = case when excluded.type = 'transfer'
				then coalesce(excluded.counterparty_org_id, transactions.counterparty_org_id) else excluded.counterparty_org_id end,
			linked_id = excluded.linked_id,
			anonymous = excluded.anonymous,
			card_id = excluded.card_id,
			status = excluded.status,
			tags = excluded.tags,
			receipt_count = excluded.receipt_count,
			receipts_missing = excluded.receipts_missing,
			comment_count = excluded.comment_count,
			local_currency = excluded.local_currency,
			local_amount_cents = excluded.local_amount_cents,
			-- A linked timestamp wins; otherwise keep an activity time we already had.
			occurred_at = coalesce(excluded.occurred_at, transactions.occurred_at),
			time_source = case when excluded.occurred_at is not null then excluded.time_source
				else transactions.time_source end,
			raw = excluded.raw,
			-- A feed-only row that turns up on a ledger becomes a ledger row.
			source = 'ledger',
			deleted_at = null,
			last_seen_at = now()
		-- What the re-checks read (see changes.ts). A new row differs from its empty old one.
		returning (old.id, old.org_id, old.date, old.amount_cents, old.memo, old.type, old.pending, old.user_id, old.card_id,
				old.linked_id, old.source, old.deleted_at)
			is distinct from (new.id, new.org_id, new.date, new.amount_cents, new.memo, new.type, new.pending, new.user_id, new.card_id,
				new.linked_id, new.source, new.deleted_at) as differs
	`);
	changed('ledger', stored.some((t) => t.differs));
	await applyActivityTimes(rows.map((r) => r.id));
}

/** Fills in times from the activity feed for rows that have no better one. */
export async function applyActivityTimes(ids?: string[]) {
	if (ids && !ids.length) return 0;
	const res = await sql`
		update transactions t set occurred_at = a.at, time_source = 'activity'
		from (
			select txn_id, min(created_at) as at from activities
			-- An invoice's money moves when it's paid, not when it's sent.
			where txn_id is not null and key <> 'invoice.create' ${ids ? sql`and txn_id = any(${ids})` : sql``}
			group by txn_id
		) a
		where a.txn_id = t.id and t.occurred_at is null
	`;
	return res.count;
}

/**
 * Each activity carries its org as HCB has it right now, balances included, so the feed keeps balances
 * current between org list refreshes. Only orgs we already have, and not whether they're listed or
 * their slug (unique, so two orgs swapping slugs could clash): the org list keeps those. Returns how
 * many changed.
 */
async function refreshOrgsFromFeed(items: ApiActivity[]) {
	const latest = new Map<string, ApiOrg>();
	for (const a of items) {
		const o = a.organization as ApiOrg | null | undefined;
		if (o?.id && o.slug && o.balances) latest.set(o.id, o);
	}
	let updated = 0;
	for (const o of latest.values()) {
		const r = orgRow(o);
		const res = await retryDeadlock(() => sql<{ renamed: boolean }[]>`
			update orgs set name = ${r.name}, category = ${r.category}, website = ${r.website}, logo = ${r.logo},
				transparent = ${r.transparent}, demo_mode = ${r.demo_mode}, frozen = ${r.frozen},
				balance_cents = ${r.balance_cents}, fee_balance_cents = ${r.fee_balance_cents},
				incoming_balance_cents = ${r.incoming_balance_cents}, total_raised_cents = ${r.total_raised_cents},
				raw = ${sql.json(r.raw as never)}
			where id = ${r.id} and raw is distinct from ${sql.json(r.raw as never)}::jsonb
			returning old.name is distinct from new.name as renamed
		`);
		changed('orgs', res.some((o) => o.renamed));
		updated += res.count;
	}
	return updated;
}

/**
 * Stores activity feed events and their users. Returns the transaction ids
 * they mention and the org ids, for the caller to follow up on.
 */
export async function upsertActivities(items: ApiActivity[]) {
	const rows = dedupe(items.filter((a) => a?.id && a.key && a.created_at)).map(activityRow);
	// Only full user objects: a bare id would blank the stored name.
	await upsertUsers(items.map((a) => a.user).filter((u): u is ApiUser => Boolean(u?.id && u.full_name !== undefined)));
	if (rows.length) {
		const added = await retryDeadlock(
			() => sql<{ key: string }[]>`insert into activities ${sql(rows)} on conflict (id) do nothing returning key`
		);
		changed('feed', added.some((a) => a.key === 'raw_pending_stripe_transaction.create'));
	}
	// Balances are a bonus here: a failure mustn't hold up the feed.
	const orgs = await refreshOrgsFromFeed(items).catch((err) => {
		console.warn(`org refresh from the feed: ${err}`);
		return 0;
	});
	return {
		stored: rows.length,
		orgs,
		txnIds: [...new Set(rows.map((r) => r.txn_id).filter((id): id is string => Boolean(id)))],
		orgIds: [...new Set(rows.map((r) => r.org_id).filter((id): id is string => Boolean(id)))]
	};
}

/**
 * Turns transactions that activity events carry, but no ledger lists, into
 * feed rows (source = 'feed'). Mostly card grant spending. Only for orgs we
 * have; never touches a ledger row. Returns how many rows it added.
 */
export async function promoteFeedTransactions(limit = 2000) {
	// The new ids come from activities_card_txn_idx alone, so the big raw json
	// is only read for events that become rows.
	const events = await sql<{ org_id: string; created_at: Date; txn: ApiTransaction }[]>`
		with fresh as materialized (
			select distinct a.txn_id from activities a
			where a.key = 'raw_pending_stripe_transaction.create' and a.txn_id is not null
				and (a.raw -> 'transaction' ->> 'amount_cents')::bigint <> 0
				and not exists (select 1 from transactions t where t.id = a.txn_id)
		)
		select distinct on (a.txn_id) a.org_id, a.created_at, a.raw -> 'transaction' as txn
		from fresh join activities a on a.txn_id = fresh.txn_id
		where a.key = 'raw_pending_stripe_transaction.create'
			and (a.raw -> 'transaction' ->> 'amount_cents')::bigint <> 0
			and exists (select 1 from orgs o where o.id = a.org_id)
		order by a.txn_id, a.created_at
		limit ${limit}
	`;
	if (!events.length) return 0;
	await upsertUsers(events.flatMap((e) => transactionUsers(e.txn)).filter((u) => u.full_name !== undefined));
	const rows = dedupe(
		events.map((e) => ({
			...transactionRow(e.txn, e.org_id),
			source: 'feed',
			occurred_at: e.created_at.toISOString(),
			time_source: 'activity'
		}))
	);
	const res = await retryDeadlock(() => sql`insert into transactions ${sql(rows)} on conflict (id) do nothing`);
	changed('ledger', res.count);
	return res.count;
}

/**
 * Fills in card swipes' merchant names, and redoes them when the cleanup rules
 * change. Goes by distinct memo, so it's quick when nothing changed.
 */
export async function refreshMerchantNames() {
	const rows = await sql<{ memo: string; merchant: string | null; merchant_key: string | null }[]>`
		select distinct memo, merchant, merchant_key from transactions where type = 'card_charge' and memo is not null
	`;
	const memos = [...new Set(rows.filter((r) => r.merchant !== merchantName(r.memo) || r.merchant_key !== merchantKey(r.memo)).map((r) => r.memo))];
	let updated = 0;
	for (let i = 0; i < memos.length; i += 1000) {
		const chunk = memos.slice(i, i + 1000);
		const res = await retryDeadlock(() => sql`
			update transactions t set merchant = v.merchant, merchant_key = v.merchant_key
			from unnest(${chunk}::text[], ${chunk.map(merchantName)}::text[], ${chunk.map(merchantKey)}::text[]) as v(memo, merchant, merchant_key)
			where t.type = 'card_charge' and t.memo = v.memo
				and (t.merchant is distinct from v.merchant or t.merchant_key is distinct from v.merchant_key)
		`);
		updated += res.count;
	}
	return updated;
}

/**
 * Hides feed swipes that are also on the org's ledger. Once the card is known,
 * any card that shows up on the ledger is a normal card (grant cards never do).
 * Before that, a ledger swipe by the same person for the same amount within
 * 5 days counts as the same one.
 */
export async function markLedgerDups() {
	const res = await sql`
		update transactions f set ledger_dup = d.dup
		from (
			select f.id, case
				-- Matched to a grant's spending page: a grant card, which never shows up on the org's ledger.
				when f.card_grant_id is not null then false
				when f.card_id is not null then exists (
					select 1 from transactions l
					where l.org_id = f.org_id and l.source = 'ledger' and l.card_id = f.card_id
				)
				else exists (
					select 1 from transactions l
					where l.org_id = f.org_id and l.source = 'ledger' and l.user_id = f.user_id
						and l.amount_cents = f.amount_cents and l.date between f.date - 5 and f.date + 5
				)
			end as dup
			from transactions f where f.source = 'feed'
		) d
		where f.id = d.id and f.ledger_dup <> d.dup
	`;
	return res.count;
}

/**
 * Flags feed card charges that never settled, mostly declined charges retried over and over, so
 * they're left out like deleted rows. HCB's feed never shows them as declined. A card lookup says so
 * outright (charge_state); without one the evidence is what's missing: a month on, the charge is
 * still pending and either its card grant's own spending list (fetched since) doesn't have it, or its
 * card has no transactions on the organization's ledger (crawled since). The flag is worked out again
 * each run, so a late match clears it.
 */
export async function markNeverSettled() {
	const res = await sql`
		with flagged as (
			select t.id from transactions t
			where t.source = 'feed' and t.type = 'card_charge' and not t.ledger_dup and t.deleted_at is null
				and t.charge_state = 'declined'
			union
			select t.id from transactions t
			join orgs o on o.id = t.org_id
			left join card_grants g on g.id = t.card_grant_id
			where t.source = 'feed' and t.type = 'card_charge' and t.pending and not t.ledger_dup and t.deleted_at is null
				and t.charge_state is distinct from 'settled'
				and coalesce(t.occurred_at, t.date::timestamptz) < now() - interval '30 days'
				and (
					(
						g.spending_fetched_at > coalesce(t.occurred_at, t.date::timestamptz) + interval '7 days'
						and not exists (select 1 from card_grant_items i where i.txn_id = t.id and i.amount_cents <> 0)
						-- An item HCB lists that wasn't paired with any row could still be this one.
						and not exists (
							select 1 from card_grant_items i
							where i.grant_id = g.id and i.txn_id is null and i.kind = 'Card charge' and i.amount_cents = t.amount_cents
						)
					)
					or (
						t.card_grant_id is null and t.card_id is not null
						and o.txn_crawled_at > coalesce(t.occurred_at, t.date::timestamptz) + interval '7 days'
						and not exists (select 1 from grant_cards gc where gc.card_id = t.card_id)
					)
				)
		)
		update transactions t set never_settled = not t.never_settled
		where t.source = 'feed' and t.never_settled <> (t.id in (select id from flagged))
	`;
	return res.count;
}

/** Upserts one page of a per-org endpoint, plus the users it mentions. */
export async function upsertObjects(items: ApiObject[], orgId: string, endpoint: string) {
	const rows = dedupe(items.filter((o) => o?.id)).map((o) => objectRow(o, orgId, endpoint));
	if (!rows.length) return 0;
	await upsertUsers(items.flatMap(objectUsers).filter((u) => u.full_name !== undefined));
	const stored = await retryDeadlock(() => sql<{ card: boolean }[]>`
		insert into objects ${sql(rows)}
		on conflict (id, org_id) do update set
			kind = excluded.kind,
			txn_id = excluded.txn_id,
			status = excluded.status,
			amount_cents = excluded.amount_cents,
			happened_at = excluded.happened_at,
			name = excluded.name,
			user_id = excluded.user_id,
			user_name = excluded.user_name,
			other_org_id = excluded.other_org_id,
			raw = excluded.raw,
			last_seen_at = now(),
			deleted_at = null
		returning new.kind = 'card' and (old.id, old.user_id, old.happened_at, old.deleted_at)
			is distinct from (new.id, new.user_id, new.happened_at, new.deleted_at) as card
	`);
	changed('cards', stored.some((o) => o.card));
	const others = [...new Set(rows.map((r) => r.other_org_id).filter((id): id is string => Boolean(id)))].sort();
	if (others.length) {
		await retryDeadlock(() => sql`
			insert into org_refs (id, source)
			select r.id, 'objects' from unnest(${others}::text[]) as r (id)
			where not exists (select 1 from orgs o where o.id = r.id)
			on conflict do nothing
		`);
	}
	return rows.length;
}

/**
 * Pairs the two sides of each transfer (same linked id, opposite signs,
 * different orgs) and fills in the other org: donor on the incoming side,
 * beneficiary on the outgoing side. Only orgs we've crawled can be paired.
 */
export async function linkTransfers() {
	const res = await sql`
		update transactions t
		set counterparty_org_id = other.org_id,
			donor = case when t.amount_cents > 0 then o.name else t.donor end,
			beneficiary = case when t.amount_cents < 0 then o.name else t.beneficiary end
		from transactions other
		join orgs o on o.id = other.org_id
		where t.type = 'transfer'
			and other.type = 'transfer'
			and other.linked_id = t.linked_id
			and other.org_id <> t.org_id
			and sign(other.amount_cents) = -sign(t.amount_cents)
			and (t.counterparty_org_id is distinct from other.org_id
				or (t.amount_cents > 0 and t.donor is distinct from o.name)
				or (t.amount_cents < 0 and t.beneficiary is distinct from o.name))
	`;
	return res.count;
}

/** A URL slug for a name: lowercase words joined by dashes, or a hash when there are none. */
const nameSlug = (name: Fragment) => sql`coalesce(
	nullif(btrim(regexp_replace(regexp_replace(lower(${name}), '[''’]', '', 'g'), '[^a-z0-9]+', '-', 'g'), '-'), ''),
	'x' || left(md5(lower(${name})), 10)
)`;

/**
 * Names the other org of transfers whose other side we don't have, from HCB's memos: "Transfer from A to B"
 * on the sending side, "Transfer from A" on the receiving side. Then rebuilds private_orgs from the names
 * HCB said are private for at least one transfer. A name stops counting once its org turns up.
 */
export async function namePrivateOrgs() {
	const cleared = await sql`
		update transactions t set other_name = null, other_slug = null
		where t.other_name is not null and (t.counterparty_org_id is not null or t.deleted_at is not null
			or lower(t.other_name) in (select lower(name) from orgs))
	`;
	const named = await sql`
		with own as (
			select t.id, t.memo, t.amount_cents, lower(t.memo) as lm, lower(o.name) as lown
			from transactions t join orgs o on o.id = t.org_id
			where t.type = 'transfer' and t.source = 'ledger' and t.linked_id like 'xfr\_%'
				and t.counterparty_org_id is null and t.deleted_at is null and t.memo is not null
		),
		parsed as (
			select id, lown, nullif(btrim(case
				when amount_cents < 0 and starts_with(lm, 'transfer from ' || lown || ' to ')
					then substr(memo, length('transfer from ' || lown || ' to ') + 1)
				when amount_cents > 0 and starts_with(lm, 'transfer from ') and right(lm, length(' to ' || lown)) = ' to ' || lown
					then substr(memo, 15, length(memo) - 14 - length(' to ' || lown))
				when amount_cents > 0 and starts_with(lm, 'transfer from ')
					then substr(memo, 15)
			end), '') as name
			from own
		),
		known as (select distinct lower(name) as ln from orgs),
		n as (
			select p.id, p.name, ${nameSlug(sql`p.name`)} as slug
			from parsed p left join known k on k.ln = lower(p.name)
			where p.name is not null and lower(p.name) <> p.lown and k.ln is null
		)
		update transactions t set other_name = n.name, other_slug = n.slug
		from n where n.id = t.id and (t.other_name is distinct from n.name or t.other_slug is distinct from n.slug)
	`;
	const orgs = await sql.begin(async (tx) => {
		await tx`delete from private_orgs`;
		// Amounts are from the public org's side, so what it sent is what the private one received.
		const res = await tx`
			insert into private_orgs (slug, name, transfers, received_cents, sent_cents, first_date, last_date)
			select other_slug, mode() within group (order by other_name), count(*),
				coalesce(-sum(amount_cents) filter (where amount_cents < 0), 0),
				coalesce(sum(amount_cents) filter (where amount_cents > 0), 0),
				min(date), max(date)
			from transactions
			where other_slug is not null and (transfer_lookup is null or transfer_lookup = 'private')
			group by other_slug
			having bool_or(transfer_lookup = 'private')
		`;
		return res.count;
	});
	return { named: named.count, cleared: cleared.count, orgs };
}

/**
 * Replaces an org's export rows, then matches them to its ledger rows.
 */
export async function storeExportRows(orgId: string, rows: ReturnType<typeof exportRows>) {
	return sql.begin(async (tx) => {
		await tx`delete from export_rows where org_id = ${orgId}`;
		for (let i = 0; i < rows.length; i += 1000) await tx`insert into export_rows ${tx(rows.slice(i, i + 1000))}`;
		return { rows: rows.length, ...(await matchExportRows(tx, orgId)) };
	});
}

/**
 * Export rows are single money movements; v3 transactions are whole HCB codes.
 * Pass 1 matches one to one by date, amount and memo. Pass 2 attaches what's
 * left (a donation's payout and fee rows, say) to a still-unmatched ledger row
 * with the same memo and sign within 5 days. Categories come from the biggest
 * row of each transaction.
 */
export async function matchExportRows(tx: TransactionSql, orgId: string) {
	await tx`update export_rows set txn_id = null where org_id = ${orgId}`;
	await tx`
		with e as (
			select n, date, amount_cents, coalesce(memo, '') as memo,
				row_number() over (partition by date, amount_cents, coalesce(memo, '') order by n) as rk
			from export_rows where org_id = ${orgId}
		), t as (
			select id, date, amount_cents, coalesce(memo, '') as memo,
				row_number() over (partition by date, amount_cents, coalesce(memo, '') order by id) as rk
			from transactions where org_id = ${orgId} and source = 'ledger' and deleted_at is null
		)
		update export_rows x set txn_id = t.id
		from e join t using (date, amount_cents, memo, rk)
		where x.org_id = ${orgId} and x.n = e.n
	`;
	await tx`
		update export_rows x set txn_id = (
			select t.id from transactions t
			where t.org_id = x.org_id and t.source = 'ledger' and t.deleted_at is null
				and t.memo = x.memo and sign(t.amount_cents) = sign(x.amount_cents)
				and t.date between x.date - 5 and x.date + 5
				and not exists (select 1 from export_rows y where y.org_id = x.org_id and y.txn_id = t.id)
			order by abs(t.date - x.date), t.id
			limit 1
		)
		where x.org_id = ${orgId} and x.txn_id is null and x.memo is not null
	`;
	const res = await tx`
		update transactions t set category_slug = x.category_slug, category_label = x.category_label
		from (
			select distinct on (txn_id) txn_id, category_slug, category_label from export_rows
			where org_id = ${orgId} and txn_id is not null
			order by txn_id, abs(amount_cents) desc
		) x
		where x.txn_id = t.id
			and (t.category_slug is distinct from x.category_slug or t.category_label is distinct from x.category_label)
	`;
	const [m] = await tx<{ matched: number }[]>`
		select count(txn_id)::int as matched from export_rows where org_id = ${orgId}
	`;
	return { matched: m.matched, categorized: res.count };
}

// ---------------------------------------------------------------- payments and card grants

const DAY = 86_400_000;

/** Ledger types each payments-page kind can show up as. */
const PAYMENT_TYPES: [string, string[]][] = [
	['check', ['check']],
	['paypal', ['paypal_transfer']],
	['ach', ['ach_transfer']],
	['wire', ['wire_transfer']],
	['wise', ['wise_transfer']],
	// The newer payments flow sends money by one of the others.
	['payment', ['check', 'ach_transfer', 'wire_transfer', 'wise_transfer']]
];
export const PAYMENT_TXN_TYPES = ['check', 'paypal_transfer', 'ach_transfer', 'wire_transfer', 'wise_transfer'];

/**
 * Replaces an org's payments with a fresh copy of its payments page, pairs them
 * with ledger rows (same amount, ledger date up to 30 days after the payment was
 * made) and fills in recipients the API leaves out (checks, PayPal).
 */
export async function storePayments(orgId: string, rows: PaymentRow[]) {
	const seen = new Map<string, number>();
	const out = rows
		.filter((r) => r.kind !== 'hcb_transfer')
		.map((r) => {
			const key = `${r.kind}|${r.created_at}`;
			const n = seen.get(key) ?? 0;
			seen.set(key, n + 1);
			return { org_id: orgId, ...r, n, txn_id: null as string | null };
		});
	const txns = await sql<{ id: string; type: string; date: Date; amount_cents: string; memo: string | null; beneficiary: string | null }[]>`
		select id, type, date, amount_cents, memo, beneficiary from transactions
		where org_id = ${orgId} and source = 'ledger' and deleted_at is null and amount_cents < 0
			and type in ${sql(PAYMENT_TXN_TYPES)}
	`;
	const used = new Set<string>();
	for (const [kind, types] of PAYMENT_TYPES) {
		const items = out.filter((p) => p.kind === kind);
		if (!items.length) continue;
		const candidates = txns
			.filter((t) => types.includes(t.type) && !used.has(t.id))
			.map((t) => ({ id: t.id, at: t.date.getTime(), amount: -Number(t.amount_cents), text: `${t.memo ?? ''} ${t.beneficiary ?? ''}` }));
		const pairs = pairByTime(
			items.map((p) => ({ at: Date.parse(p.created_at), amount: p.amount_cents, name: p.name })),
			candidates,
			{ before: 2 * DAY, after: 30 * DAY }
		);
		for (const [i, id] of pairs) {
			items[i].txn_id = id;
			used.add(id);
		}
	}
	// A payment sent by Wise shows a different amount on the payments page than on the ledger, which
	// has the dollars after conversion. Those are paired by the recipient's name instead.
	const unpaired = out.filter((p) => (p.kind === 'payment' || p.kind === 'wise') && !p.txn_id && p.name);
	const wise = txns
		.filter((t) => t.type === 'wise_transfer' && !used.has(t.id))
		.map((t) => ({ id: t.id, at: t.date.getTime(), amount: -Number(t.amount_cents), text: `${t.memo ?? ''} ${t.beneficiary ?? ''}` }));
	const byName = pairByTime(
		unpaired.map((p) => ({ at: Date.parse(p.created_at), amount: p.amount_cents, name: p.name })),
		wise,
		{ before: 2 * DAY, after: 30 * DAY, requireName: true, anyAmount: true }
	);
	for (const [i, id] of byName) {
		unpaired[i].txn_id = id;
		used.add(id);
	}
	return sql.begin(async (tx) => {
		await tx`delete from payments where org_id = ${orgId}`;
		for (let i = 0; i < out.length; i += 1000) await tx`insert into payments ${tx(out.slice(i, i + 1000))}`;
		const named = await tx`
			update transactions t set beneficiary = p.name
			from payments p
			where p.org_id = ${orgId} and p.txn_id = t.id and p.name is not null
				and t.type in ('check', 'paypal_transfer') and t.beneficiary is null
		`;
		return { rows: out.length, matched: used.size, named: named.count };
	});
}

/** Upserts one org's card grant list, then pairs new grants with their funding rows on the ledger. */
export async function storeCardGrants(orgId: string, rows: CardGrantRow[]) {
	const unique = [...new Map(rows.map((r) => [r.id, { org_id: orgId, ...r }])).values()];
	for (let i = 0; i < unique.length; i += 1000) {
		await sql`
			insert into card_grants ${sql(unique.slice(i, i + 1000))}
			on conflict (id) do update set
				org_id = excluded.org_id,
				status = excluded.status,
				recipient = excluded.recipient,
				purpose = excluded.purpose,
				amount_cents = excluded.amount_cents,
				balance_cents = excluded.balance_cents,
				recipient_photo = excluded.recipient_photo,
				last_seen_at = now()
		`;
	}
	// Every user's photo URL is unique, so the avatar names the recipient.
	await sql`
		update card_grants g set user_id = u.id
		from users u
		where g.org_id = ${orgId} and g.user_id is null and g.recipient_photo <> ''
			and split_part(u.photo, '?', 1) = split_part(g.recipient_photo, '?', 1)
			and (select count(*) from users x where split_part(x.photo, '?', 1) = split_part(g.recipient_photo, '?', 1)) = 1
	`;
	return { grants: unique.length, funded: await pairGrantFunding(orgId) };
}

/**
 * Pairs an org's grants with the ledger rows that funded them. Funding rows read "Grant to <name>"
 * for the grant's first amount. A grant topped up since has a bigger amount than its funding row,
 * so grants left over after the exact pass pair with a row that names their recipient and is no bigger.
 */
export async function pairGrantFunding(orgId: string) {
	const grants = await sql<{ id: string; created_at: Date; amount_cents: string; recipient: string | null }[]>`
		select id, created_at, amount_cents, recipient from card_grants where org_id = ${orgId} and funding_txn_id is null
	`;
	const txns = await sql<{ id: string; date: Date; amount_cents: string; memo: string | null }[]>`
		select t.id, t.date, t.amount_cents, t.memo from transactions t
		where t.org_id = ${orgId} and t.source = 'ledger' and t.deleted_at is null and t.type = 'card_grant' and t.amount_cents < 0
			and not exists (select 1 from card_grants g where g.funding_txn_id = t.id)
	`;
	const items = grants.map((g) => ({ at: g.created_at.getTime(), amount: Number(g.amount_cents), name: g.recipient }));
	const candidates = txns.map((t) => ({ id: t.id, at: t.date.getTime(), amount: -Number(t.amount_cents), text: t.memo ?? '' }));
	const window = { before: DAY, after: 3 * DAY };
	const pairs = pairByTime(items, candidates, window);
	const used = new Set(pairs.values());
	const left = items.flatMap((it, i) => (pairs.has(i) ? [] : [{ it, i }]));
	const topped = pairByTime(
		left.map((l) => l.it),
		candidates.filter((c) => !used.has(c.id)),
		{ ...window, requireName: true, anyAmount: true, atMost: true }
	);
	for (const [j, id] of topped) pairs.set(left[j].i, id);
	for (const [i, id] of pairs) await sql`update card_grants set funding_txn_id = ${id} where id = ${grants[i].id}`;
	return pairs.size;
}

/**
 * Pairs canceled grants with the ledger transfer that returned their money. The
 * grant's spending page lists the return ("Returning canceled grant to <name>")
 * with its amount and time; the ledger row has the same memo and amount, dated
 * that day or soon after. Local only, no HCB requests.
 */
export async function linkGrantReturns(grantIds: string[] | null = null) {
	const items = await sql<{ grant_id: string; org_id: string; at: Date; amount_cents: string; memo: string }[]>`
		select i.grant_id, g.org_id, i.at, i.amount_cents, i.memo
		from card_grant_items i join card_grants g on g.id = i.grant_id
		where i.kind = 'Card grant' and i.memo ilike 'Returning canceled grant%' and g.return_txn_id is null
			${grantIds ? sql`and g.id = any(${grantIds})` : sql``}
	`;
	if (!items.length) return 0;
	const orgIds = [...new Set(items.map((i) => i.org_id))];
	const txns = await sql<{ id: string; org_id: string; date: Date; amount_cents: string; memo: string }[]>`
		select t.id, t.org_id, t.date, t.amount_cents, t.memo from transactions t
		where t.org_id = any(${orgIds}) and t.source = 'ledger' and t.deleted_at is null and t.amount_cents > 0
			and t.memo ilike 'Returning canceled grant%'
			and not exists (select 1 from card_grants g where g.return_txn_id = t.id)
	`;
	let linked = 0;
	for (const orgId of orgIds) {
		const its = items.filter((i) => i.org_id === orgId);
		const cands = txns.filter((t) => t.org_id === orgId);
		if (!cands.length) continue;
		// The page lists the return as money leaving the grant, so its amount is negative there.
		const pairs = pairByTime(
			its.map((i) => ({ at: i.at.getTime(), amount: -Number(i.amount_cents), name: i.memo })),
			cands.map((t) => ({ id: t.id, at: t.date.getTime(), amount: Number(t.amount_cents), text: t.memo })),
			{ before: DAY, after: 3 * DAY, requireName: true }
		);
		for (const [i, id] of pairs) await sql`update card_grants set return_txn_id = ${id} where id = ${its[i].grant_id}`;
		linked += pairs.size;
	}
	return linked;
}

/**
 * Links a grant's own money rows on its spending page (the funding, each top-up, the return) to the
 * same rows on the organization's ledger, which carry the same memo and the opposite amount. The
 * funding row then becomes the grant's funding_txn_id, replacing any guess from pairGrantFunding.
 * Local only, no HCB requests.
 */
export async function linkGrantLedger(grantIds: string[] | null = null) {
	const items = await sql<{ grant_id: string; n: number; org_id: string; at: Date; amount_cents: string; memo: string }[]>`
		select i.grant_id, i.n, g.org_id, i.at, i.amount_cents, i.memo
		from card_grant_items i join card_grants g on g.id = i.grant_id
		where i.kind = 'Card grant' and i.txn_id is null and i.memo is not null and i.amount_cents <> 0
			${grantIds ? sql`and g.id = any(${grantIds})` : sql``}
	`;
	let linked = 0;
	if (items.length) {
		const orgIds = [...new Set(items.map((i) => i.org_id))];
		const txns = await sql<{ id: string; org_id: string; date: Date; amount_cents: string; memo: string }[]>`
			select t.id, t.org_id, t.date, t.amount_cents, t.memo from transactions t
			where t.org_id = any(${orgIds}) and t.source = 'ledger' and t.deleted_at is null
				and (t.memo ilike 'Grant to %' or t.memo ilike 'Topup of grant to %' or t.memo ilike 'Returning canceled grant%')
				and not exists (select 1 from card_grant_items i where i.txn_id = t.id)
		`;
		const byOrg = new Map<string, (typeof txns)[number][]>();
		for (const t of txns) (byOrg.get(t.org_id) ?? byOrg.set(t.org_id, []).get(t.org_id)!).push(t);
		for (const orgId of orgIds) {
			const cands = byOrg.get(orgId);
			if (!cands) continue;
			const its = items.filter((i) => i.org_id === orgId);
			// Money into the grant is money out of the organization, and back again for a return.
			const pairs = pairByTime(
				its.map((i) => ({ at: i.at.getTime(), amount: -Number(i.amount_cents), name: i.memo })),
				cands.map((t) => ({ id: t.id, at: t.date.getTime(), amount: Number(t.amount_cents), text: t.memo })),
				{ before: DAY, after: 3 * DAY, requireName: true, exactName: true }
			);
			for (const [i, id] of pairs) await sql`update card_grant_items set txn_id = ${id} where grant_id = ${its[i].grant_id} and n = ${its[i].n}`;
			linked += pairs.size;
		}
	}
	// A grant's first funding row, where its spending page lists one, settles which ledger row funded it.
	const first = sql`
		select distinct on (i.grant_id) i.grant_id, i.txn_id from card_grant_items i
		where i.kind = 'Card grant' and i.memo ilike 'Grant to %' and i.txn_id is not null
			${grantIds ? sql`and i.grant_id = any(${grantIds})` : sql``}
		order by i.grant_id, i.at, i.n desc
	`;
	// A grant paired with another's funding row by an earlier guess gives it up, then pairs again.
	const freed = await sql<{ org_id: string }[]>`
		update card_grants g set funding_txn_id = null from (${first}) f
		where g.funding_txn_id = f.txn_id and g.id <> f.grant_id
		returning g.org_id
	`;
	await sql`
		update card_grants g set funding_txn_id = f.txn_id from (${first}) f
		where g.id = f.grant_id and g.funding_txn_id is distinct from f.txn_id
	`;
	for (const orgId of new Set(freed.map((f) => f.org_id))) await pairGrantFunding(orgId);
	return linked;
}

/** Replaces a grant's spending rows, then pairs its card charges with swipes (see matchGrantItems). */
export async function storeGrantItems(grant: { id: string; org_id: string; balance_cents: number }, items: GrantItemRow[]) {
	const rows = items.map((it, n) => ({ grant_id: grant.id, n, ...it, txn_id: null as string | null }));
	await sql.begin(async (tx) => {
		await tx`delete from card_grant_items where grant_id = ${grant.id}`;
		for (let i = 0; i < rows.length; i += 1000) await tx`insert into card_grant_items ${tx(rows.slice(i, i + 1000))}`;
		await tx`
			update card_grants set spending_fetched_at = now(), spending_balance_cents = ${grant.balance_cents}
			where id = ${grant.id}
		`;
	});
	const r = await matchGrantItems(grant.id);
	await linkGrantLedger([grant.id]);
	await linkGrantReturns([grant.id]);
	return { items: rows.length, ...r };
}

// A swipe's own counts from the feed, for when a grant lets go of it.
const feedCounts = sql`
	receipt_count = coalesce((t.raw -> 'receipts' ->> 'count')::int, 0),
	receipts_missing = coalesce((t.raw -> 'receipts' ->> 'missing')::boolean, false),
	comment_count = coalesce((t.raw -> 'comments' ->> 'count')::int, 0)
`;

/**
 * Pairs a grant's stored card charges with the feed swipes we have (same amount and merchant, within
 * 5 days: the feed shows when a charge was authorized, the grant page when it settled). Only swipes by
 * the grant's recipient count, since people on the same trip make identical swipes, and once the
 * grant's card is known only swipes on it (or not looked up yet). Swipes it paired before and doesn't
 * now go back to their own counts. Local only, no HCB requests.
 */
export async function matchGrantItems(grantId: string) {
	const [grant] = await sql<{ id: string; org_id: string; user_id: string | null; card_id: string | null }[]>`
		select id, org_id, user_id, card_id from card_grants where id = ${grantId}
	`;
	if (!grant) return { charges: 0, matched: 0 };
	// $0 rows are declined, reversed or released charges, which never show up as swipes.
	const charges = await sql<{ n: number; at: Date; memo: string | null; amount_cents: number; receipt_count: number; receipts_missing: boolean; comment_count: number }[]>`
		select n, at, memo, amount_cents::float8 as amount_cents, receipt_count, receipts_missing, comment_count
		from card_grant_items where grant_id = ${grant.id} and kind is distinct from 'Card grant' and amount_cents <> 0
	`;
	const times = charges.map((c) => c.at.getTime());
	const txns = charges.length
		? await sql<{ id: string; at: Date; amount_cents: string; memo: string | null }[]>`
				select t.id, coalesce(t.occurred_at, t.date) as at, t.amount_cents, t.memo from transactions t
				where t.org_id = ${grant.org_id} and t.source = 'feed' and not t.ledger_dup and t.deleted_at is null
					and t.charge_state is distinct from 'declined'
					and (t.card_grant_id is null or t.card_grant_id = ${grant.id})
					${grant.user_id ? sql`and t.user_id = ${grant.user_id}` : sql``}
					${grant.card_id ? sql`and (t.card_id is null or t.card_id = ${grant.card_id})` : sql``}
					and (t.card_id is null or not exists (select 1 from card_grants o where o.card_id = t.card_id and o.id <> ${grant.id}))
					and coalesce(t.occurred_at, t.date) between ${new Date(Math.min(...times) - 6 * DAY)} and ${new Date(Math.max(...times) + 2 * DAY)}
			`
		: [];
	const pairs = pairByTime(
		charges.map((c) => ({ at: c.at.getTime(), amount: c.amount_cents, name: c.memo })),
		txns.map((t) => ({ id: t.id, at: t.at.getTime(), amount: Number(t.amount_cents), text: t.memo ?? '' })),
		{ before: 5 * DAY, after: DAY, requireName: true }
	);
	const matched = [...pairs].map(([i, id]) => ({ ...charges[i], txn_id: id }));
	const ids = matched.map((m) => m.txn_id);
	await sql.begin(async (tx) => {
		// Only the spending rows: the grant's own funding rows are linked by linkGrantLedger.
		await tx`update card_grant_items set txn_id = null where grant_id = ${grant.id} and txn_id is not null and kind is distinct from 'Card grant'`;
		await tx`
			update transactions t set card_grant_id = null, ${feedCounts}
			where t.card_grant_id = ${grant.id} and not (t.id = any(${ids}::text[]))
				${grant.card_id ? tx`and t.card_id is distinct from ${grant.card_id}` : tx``}
		`;
		if (!matched.length) return;
		await tx`
			update card_grant_items i set txn_id = v.txn_id
			from (select unnest(${matched.map((m) => m.n)}::int[]) as n, unnest(${ids}::text[]) as txn_id) v
			where i.grant_id = ${grant.id} and i.n = v.n
		`;
		// The page's receipt and comment counts are current; the feed's are from the moment of the swipe.
		await tx`
			update transactions t set card_grant_id = ${grant.id}, receipt_count = v.rc, receipts_missing = v.rm, comment_count = v.cc
			from (
				select unnest(${ids}::text[]) as id, unnest(${matched.map((m) => m.receipt_count)}::int[]) as rc,
					unnest(${matched.map((m) => m.receipts_missing)}::boolean[]) as rm, unnest(${matched.map((m) => m.comment_count)}::int[]) as cc
			) v
			where t.id = v.id
		`;
	});
	return { charges: charges.length, matched: matched.length };
}

/**
 * Each grant has its own card, and each card at most one grant (HCB keeps both unique). A grant's card
 * is the one most of its paired swipes were on, if it's the recipient's and no other grant has it. Then
 * the card decides: every swipe on it joins the grant, and swipes on other cards leave it.
 */
export async function linkGrantCards() {
	// A card that isn't the recipient's, was issued before the grant, swiped on the org's own ledger (a
	// normal card), or that another grant has too was learned from a swipe paired by mistake. Shared ones
	// are taken from every grant and handed out again below.
	const wrong = await sql<{ id: string }[]>`
		update card_grants g set card_id = null
		where g.card_id is not null and (
			(g.user_id is not null
				and exists (select 1 from objects c where c.id = g.card_id and c.kind = 'card' and c.user_id <> g.user_id))
			or exists (select 1 from objects c where c.id = g.card_id and c.kind = 'card' and c.happened_at::date < g.created_at::date)
			or exists (select 1 from transactions l where l.card_id = g.card_id and l.source = 'ledger')
			or exists (select 1 from card_grants o where o.card_id = g.card_id and o.id <> g.id)
		)
		returning g.id
	`;
	const cards = await sql`
		update card_grants g set card_id = v.card_id
		from (
			select distinct on (card_id) grant_id, card_id from (
				select distinct on (i.grant_id) i.grant_id, t.card_id, count(*) as n
				from card_grant_items i
				join transactions t on t.id = i.txn_id
				join card_grants g on g.id = i.grant_id
				where t.card_id is not null and g.card_id is null
					and not exists (select 1 from card_grants o where o.card_id = t.card_id)
					and not exists (select 1 from transactions l where l.card_id = t.card_id and l.source = 'ledger')
					and not exists (
						select 1 from objects c where c.id = t.card_id and c.kind = 'card'
							and (c.user_id is distinct from g.user_id or c.happened_at::date < g.created_at::date)
					)
				group by i.grant_id, t.card_id
				order by i.grant_id, count(*) desc
			) best
			order by card_id, n desc
		) v
		where v.grant_id = g.id
		returning g.id
	`;
	const left = await sql<{ id: string }[]>`
		update transactions t set card_grant_id = null, ${feedCounts}
		from card_grants g
		where g.id = t.card_grant_id and g.card_id is not null and t.card_id is not null and t.card_id <> g.card_id
		returning g.id
	`;
	await sql`
		update card_grant_items i set txn_id = null
		from transactions t
		where t.id = i.txn_id and t.card_grant_id is distinct from i.grant_id
			-- The grant's own funding rows sit on the org's ledger, not on the grant (see linkGrantLedger).
			and i.kind is distinct from 'Card grant'
	`;
	const swipes = await sql`
		update transactions t set card_grant_id = g.id
		from card_grants g
		where t.card_id = g.card_id and t.org_id = g.org_id and t.source = 'feed' and t.card_grant_id is distinct from g.id
	`;
	// Grants whose card changed or that lost swipes pair their rows again.
	const rematch = new Set([...wrong, ...cards, ...left].map((g) => g.id));
	for (const id of rematch) await matchGrantItems(id);
	changed('grants', rematch.size + swipes.count);
	return { cards: cards.count, wrongCards: wrong.count, swipes: swipes.count, left: left.count, rematched: rematch.size };
}

/** linkGrantCards for the worker, which asks after every round of grant pages and card lookups. */
export const relinkGrantCards = whenChanged(['ledger', 'cards', 'grants'], linkGrantCards);

/**
 * Which cards are grant cards (see pairGrantsToCards). Grants whose card is
 * already known from card lookups are anchors: kept as they are, and their
 * cards left out of the guessing. Cards that swiped on the org's ledger are
 * normal cards (grant cards never do). With `withKnown`, the known pairs are
 * guessed too, to check the guessing against them.
 */
export async function planGrantCards(withKnown = false) {
	const grants = await sql<{ id: string; org_id: string; user_id: string; created_at: Date; card_id: string | null }[]>`
		select id, org_id, user_id, created_at, card_id from card_grants
		where user_id is not null and status is distinct from 'Invited'
	`;
	const known = new Map(grants.filter((g) => g.card_id).map((g) => [g.id, g.card_id!]));
	const knownCards = new Set(known.values());
	const cards = await sql<{ id: string; org_id: string; user_id: string; happened_at: Date }[]>`
		select c.id, c.org_id, c.user_id, c.happened_at from objects c
		where c.kind = 'card' and c.deleted_at is null and c.happened_at is not null
			and c.user_id in (select user_id from card_grants where user_id is not null)
			and not exists (select 1 from transactions t where t.card_id = c.id and t.source = 'ledger')
	`;
	const owner = (o: { org_id: string; user_id: string }) => `${o.org_id}|${o.user_id}`;
	const guessed = pairGrantsToCards(
		grants.filter((g) => withKnown || !g.card_id).map((g) => ({ id: g.id, owner: owner(g), at: g.created_at.getTime() })),
		cards.filter((c) => withKnown || !knownCards.has(c.id)).map((c) => ({ id: c.id, owner: owner(c), at: c.happened_at.getTime() }))
	);
	const orgOf = new Map(grants.map((g) => [g.id, g.org_id]));
	const cardOrg = new Map(cards.map((c) => [c.id, c.org_id]));
	return { ...guessed, known, orgOf, cardOrg };
}

/** Rebuilds grant_cards: known grant cards, guessed ones, and grant cards of unclear grants. */
export async function pairGrantCards() {
	const { pairs, ambiguous, known, orgOf, cardOrg } = await planGrantCards();
	const rows = new Map<string, { card_id: string; org_id: string; grant_id: string | null }>();
	for (const id of ambiguous) rows.set(id, { card_id: id, org_id: cardOrg.get(id)!, grant_id: null });
	for (const [grant, card] of [...pairs, ...known]) rows.set(card, { card_id: card, org_id: orgOf.get(grant)!, grant_id: grant });
	const list = [...rows.values()];
	await sql.begin(async (tx) => {
		await tx`delete from grant_cards`;
		for (let i = 0; i < list.length; i += 1000) await tx`insert into grant_cards ${tx(list.slice(i, i + 1000))}`;
	});
	return { paired: pairs.size + known.size, unclear: ambiguous.size };
}

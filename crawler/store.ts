import type { TransactionSql } from 'postgres';
import { sql } from '../src/lib/server/db';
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
	await retryDeadlock(() => sql`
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
	`);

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
	await retryDeadlock(() => sql`
		insert into transactions ${sql(rows)}
		on conflict (id) do update set
			org_id = excluded.org_id,
			date = excluded.date,
			amount_cents = excluded.amount_cents,
			memo = excluded.memo,
			type = excluded.type,
			pending = excluded.pending,
			user_id = excluded.user_id,
			user_name = excluded.user_name,
			-- Transfer counterparties come from linkTransfers(), not the API, so keep them.
			beneficiary = case when excluded.type = 'transfer'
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
	`);
	await applyActivityTimes(rows.map((r) => r.id));
}

/** Fills in times from the activity feed for rows that have no better one. */
export async function applyActivityTimes(ids?: string[]) {
	if (ids && !ids.length) return 0;
	const res = await sql`
		update transactions t set occurred_at = a.at, time_source = 'activity'
		from (
			select txn_id, min(created_at) as at from activities
			where txn_id is not null ${ids ? sql`and txn_id = any(${ids})` : sql``}
			group by txn_id
		) a
		where a.txn_id = t.id and t.occurred_at is null
	`;
	return res.count;
}

/**
 * Stores activity feed events and their users. Returns the transaction ids
 * they mention and the org ids, for the caller to follow up on.
 */
export async function upsertActivities(items: ApiActivity[]) {
	const rows = dedupe(items.filter((a) => a?.id && a.key && a.created_at)).map(activityRow);
	// Only full user objects: a bare id would blank the stored name.
	await upsertUsers(items.map((a) => a.user).filter((u): u is ApiUser => Boolean(u?.id && u.full_name !== undefined)));
	if (rows.length) await retryDeadlock(() => sql`insert into activities ${sql(rows)} on conflict (id) do nothing`);
	return {
		stored: rows.length,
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
	const events = await sql<{ org_id: string; created_at: Date; txn: ApiTransaction }[]>`
		select distinct on (a.txn_id) a.org_id, a.created_at, a.raw -> 'transaction' as txn
		from activities a
		where a.key = 'raw_pending_stripe_transaction.create' and a.txn_id is not null
			and (a.raw -> 'transaction' ->> 'amount_cents')::bigint <> 0
			and exists (select 1 from orgs o where o.id = a.org_id)
			and not exists (select 1 from transactions t where t.id = a.txn_id)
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
	return res.count;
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

/** Upserts one page of a per-org endpoint, plus the users it mentions. */
export async function upsertObjects(items: ApiObject[], orgId: string, endpoint: string) {
	const rows = dedupe(items.filter((o) => o?.id)).map((o) => objectRow(o, orgId, endpoint));
	if (!rows.length) return 0;
	await upsertUsers(items.flatMap(objectUsers).filter((u) => u.full_name !== undefined));
	await retryDeadlock(() => sql`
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
	`);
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

// Manual crawler commands. Normally the worker (`bun run start`) does all of this on its own.
//
//   bun crawler/cli.ts orgs                 refresh the public org list
//   bun crawler/cli.ts txns <slug|id> ...   full crawl of these orgs, right now
//   bun crawler/cli.ts objects <slug|id> ... cards, invoices, transfers... of these orgs
//   bun crawler/cli.ts discover [N]         look for unlisted orgs (N transfer lookups)
//   bun crawler/cli.ts link                 pair both sides of transfers
//   bun crawler/cli.ts check                gate 1: stored rows vs each org's x-total
//   bun crawler/cli.ts merchants            redo card swipes' merchant names
//   bun crawler/cli.ts grants               pair every grant's spending rows with swipes again
//   bun crawler/cli.ts deposits             fetch check deposits stored before HCB linked them
//   bun crawler/cli.ts funding              link grants' funding and top-ups to their ledger rows again

import { sql } from '../src/lib/server/db';
import { EXPAND, HttpError, getOne, limiter, startRequestLog } from './hcb';
import { transactionShape } from './shapes';
import { linkGrantCards, markLedgerDups, markNeverSettled, linkGrantLedger, matchGrantItems, namePrivateOrgs, pairGrantCards, pairGrantFunding, refreshMerchantNames, upsertTransactions } from './store';
import { crawlOrgFull, crawlOrgList, crawlOrgObjects, discover, gateReport, linkGrantReturns, linkTransfers, pool } from './tasks';

async function findOrgs(refs: string[]) {
	const orgs = await sql<{ id: string; slug: string }[]>`
		select id, slug from orgs where slug = any(${refs}) or id = any(${refs})
	`;
	const missing = refs.filter((r) => !orgs.some((o) => o.slug === r || o.id === r));
	if (missing.length) console.warn(`not in orgs table (run "orgs" first?): ${missing.join(', ')}`);
	return orgs;
}

async function crawlObjects(refs: string[]) {
	for (const org of await findOrgs(refs)) {
		const r = await crawlOrgObjects(org);
		console.log(`${org.slug}: ${r.records} records in ${r.requests} requests${r.deleted ? `, ${r.deleted} marked deleted` : ''}`);
	}
}

async function crawlTxns(refs: string[]) {
	const orgs = await findOrgs(refs);
	await pool(orgs, 2, async (org) => {
		try {
			const r = await crawlOrgFull(org);
			console.log(`${org.slug}: ${r.txns} txns in ${r.pages} pages${r.deleted ? `, ${r.deleted} marked deleted` : ''}`);
		} catch (err) {
			console.error(`${org.slug}: failed: ${err}`);
		}
	});
	console.log(`linked ${await linkTransfers()} transfer sides`);
}

// Drops grant cards that can't be right, pairs every grant's stored rows again, then learns cards anew.
async function rematchGrants() {
	console.log('cards:', await linkGrantCards());
	const grants = await sql<{ id: string }[]>`select distinct grant_id as id from card_grant_items`;
	let matched = 0;
	for (const [i, g] of grants.entries()) {
		matched += (await matchGrantItems(g.id)).matched;
		if (i % 2000 === 0) console.log(`${i}/${grants.length} grants`);
	}
	console.log(`${matched} charges paired across ${grants.length} grants`);
	console.log('cards:', await linkGrantCards());
	console.log(`${await markLedgerDups()} duplicate flags, ${await markNeverSettled()} never-settled flags changed`);
	console.log('grant cards:', await pairGrantCards());
}

// Links grants' funding and top-up rows to the ledger, then pairs grants still without a funding row,
// as the crawler does after each read of a grant's spending and of an org's grants.
async function repairFunding() {
	console.log(`${await linkGrantLedger()} funding, top-up and return rows linked to the ledger`);
	const orgs = await sql<{ id: string; slug: string }[]>`
		select distinct o.id, o.slug from orgs o join card_grants g on g.org_id = o.id where g.funding_txn_id is null
	`;
	let paired = 0;
	for (const o of orgs) paired += await pairGrantFunding(o.id);
	console.log(`${paired} grants paired with their funding across ${orgs.length} orgs`);
}

// HCB sent check deposits without a type or their deposit until hackclub/hcb#16331, so rows
// stored before then lack the depositor and status. Fetching each one again fills them in.
async function refetchDeposits() {
	const rows = await sql<{ id: string; org_id: string }[]>`
		select id, org_id from transactions
		where type = 'check_deposit' and linked_id is null and deleted_at is null and source = 'ledger'
		order by date desc
	`;
	let done = 0;
	const failed: string[] = [];
	await pool(rows, 8, async (row) => {
		try {
			const t = await getOne(`/transactions/${row.id}`, transactionShape, { expand: EXPAND });
			await upsertTransactions([t], row.org_id);
		} catch (err) {
			failed.push(`${row.id}: ${err instanceof HttpError ? err.status : err}`);
		}
		if (++done % 200 === 0) console.log(`${done}/${rows.length}`);
	});
	// The org's check deposit list can lag behind, so its records take the fresh status too.
	const synced = await sql`
		update objects o set status = t.status from transactions t
		where t.type = 'check_deposit' and o.id = t.linked_id and t.status is not null and o.status is distinct from t.status
	`;
	console.log(`${rows.length - failed.length}/${rows.length} fetched, ${synced.count} records got a newer status`);
	for (const f of failed) console.log(`failed ${f}`);
}

const [cmd, ...args] = process.argv.slice(2);
const requestLog = await startRequestLog();
try {
	if (cmd === 'orgs') console.log(await crawlOrgList());
	else if (cmd === 'txns') await crawlTxns(args);
	else if (cmd === 'objects') await crawlObjects(args);
	else if (cmd === 'discover') console.log(await discover(Number(args[0] ?? 60)));
	else if (cmd === 'link') {
		console.log(`linked ${await linkTransfers()} transfer sides, ${await linkGrantReturns()} canceled grant returns`);
		console.log(await namePrivateOrgs());
	}
	else if (cmd === 'merchants') console.log(`${await refreshMerchantNames()} card swipes got new merchant names`);
	else if (cmd === 'grants') await rematchGrants();
	else if (cmd === 'deposits') await refetchDeposits();
	else if (cmd === 'funding') await repairFunding();
	else if (cmd === 'check') {
		const r = await gateReport();
		for (const p of r.problems) console.log(p);
		console.log(`gate 1: ${r.ok}/${r.attempted} crawled orgs match exactly`);
	} else console.log('usage: bun crawler/cli.ts orgs | txns <slug...> | objects <slug...> | discover [N] | link | check | merchants | grants | deposits');
} finally {
	await requestLog.flush();
	await sql.end();
	if (limiter.total) console.log(`${limiter.total} HCB requests`);
}

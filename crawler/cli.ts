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

import { sql } from '../src/lib/server/db';
import { limiter, startRequestLog } from './hcb';
import { linkGrantCards, markLedgerDups, markNeverSettled, matchGrantItems, namePrivateOrgs, pairGrantCards, refreshMerchantNames } from './store';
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
	else if (cmd === 'check') {
		const r = await gateReport();
		for (const p of r.problems) console.log(p);
		console.log(`gate 1: ${r.ok}/${r.attempted} crawled orgs match exactly`);
	} else console.log('usage: bun crawler/cli.ts orgs | txns <slug...> | objects <slug...> | discover [N] | link | check | merchants | grants');
} finally {
	await requestLog.flush();
	await sql.end();
	if (limiter.total) console.log(`${limiter.total} HCB requests`);
}

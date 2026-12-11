// Renders a link preview card of every kind to PNG files, to look at before deploying a change to them.
// Needs a running server and DATABASE_URL, which picks real examples of each kind.
//   bun scripts/og-preview.ts [server, default http://localhost:5173] [folder, default og-preview]
// Writes each card, cards.png with every card, and slack.png with each card's middle square at the
// size Slack shows it. Uses ImageMagick for the two sheets.
import postgres from 'postgres';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const server = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '');
const folder = process.argv[3] ?? 'og-preview';
const sql = postgres(process.env.DATABASE_URL ?? '', { max: 2 });
const LEDGER = sql`t.deleted_at is null and not t.ledger_dup and not t.never_settled`;

async function one(query: Promise<{ key: string }[]>) {
	const [row] = await query;
	return row?.key ?? null;
}

const samples: [string, string | null][] = [
	['site', ''],
	['org, logo, many members', await one(sql`select slug as key from orgs where logo is not null order by txn_total desc nulls last limit 1`)],
	[
		'org, no logo',
		await one(sql`select o.slug as key from orgs o where o.logo is null and not o.stale
			and (select count(*) from org_members m where m.org_id = o.id) between 2 and 4 order by o.txn_total desc nulls last limit 1`)
	],
	['org, long name', await one(sql`select slug as key from orgs where not stale order by length(name) desc, txn_total desc nulls last limit 1`)],
	[
		'user, photo',
		await one(sql`select u.id as key from users u where u.photo is not null
			order by (select count(*) from org_members m where m.user_id = u.id) desc limit 1`)
	],
	['user, no photo', await one(sql`select u.id as key from users u where u.photo is null and u.full_name is not null limit 1`)],
	['merchant', 'Amazon'],
	['payee', 'ISOURCE ASIA LIMITED'],
	['payee, one payment', await one(sql`select beneficiary as key from transactions t where t.type = 'check' and ${LEDGER} and t.amount_cents < 0 and t.beneficiary is not null group by beneficiary having count(*) = 1 limit 1`)],
	['merchant, one org', await one(sql`select merchant as key from transactions t where t.type = 'card_charge' and ${LEDGER} and t.merchant is not null group by merchant having count(distinct org_id) = 1 order by count(*) desc limit 1`)],
	[
		'txn, person',
		await one(sql`select t.id as key from transactions t join users u on u.id = t.user_id
			where u.photo is not null and ${LEDGER} and t.memo is not null order by t.date desc nulls last limit 1`)
	],
	['txn, long memo', await one(sql`select t.id as key from transactions t where ${LEDGER} and t.date > now() - interval '60 days' order by length(t.memo) desc nulls last limit 1`)],
	['card', await one(sql`select c.id as key from objects c where c.kind = 'card' and c.user_id is not null order by c.happened_at desc nulls last limit 1`)],
	['grant', await one(sql`select id as key from card_grants where purpose is not null order by created_at desc limit 1`)],
	[
		'people, busiest',
		await one(sql`select user_id as key from transactions t where t.amount_cents < 0 and ${LEDGER} and t.user_id is not null group by 1 order by count(*) desc limit 1`)
	],
	[
		'people, one org',
		await one(sql`select t.user_id || '/' || o.slug as key from transactions t join orgs o on o.id = t.org_id where t.amount_cents < 0 and ${LEDGER} and t.user_id is not null and o.logo is not null group by t.user_id, o.slug order by count(*) desc limit 1`)
	],
	['people, no photo', await one(sql`select u.id as key from users u where u.photo is null and exists (select 1 from transactions t where t.user_id = u.id and t.amount_cents < 0) limit 1`)],
	['private', await one(sql`select slug as key from private_orgs order by received_cents desc nulls last limit 1`)],
	...['feed', 'merchants', 'rankings', 'stats', 'status', 'transfers', 'people', 'grants', 'mcp'].map((name): [string, string] => [`page, ${name}`, name])
];
await sql.end();

const kind = (label: string) => label.split(',')[0];
await mkdir(folder, { recursive: true });
const files: string[] = [];
for (const [label, key] of samples) {
	if (key === null) {
		console.log(`skip  ${label}: no example in the database`);
		continue;
	}
	// A person's card can end in /<org slug>, a real path segment.
	const path = key ? `/og/${kind(label)}/${key.split('/').map(encodeURIComponent).join('/')}` : '/og/site';
	const res = await fetch(server + path);
	if (!res.ok) {
		console.log(`fail  ${label}: ${res.status} ${path}`);
		continue;
	}
	const file = join(folder, `${files.length + 1}-${label.replace(/[^a-z]+/g, '-')}.png`);
	await Bun.write(file, await res.arrayBuffer());
	files.push(file);
	console.log(`ok    ${label}: ${path}`);
}

const magick = (...args: string[]) => Bun.spawnSync(['magick', ...args], { stderr: 'inherit' });
magick('montage', ...files, '-tile', '3x', '-geometry', '600x315+8+8', '-background', '#e6e6e6', join(folder, 'cards.png'));
// Slack crops to the middle square and draws it about 110px tall.
const crops = files.map((file) => ['(', file, '-gravity', 'center', '-crop', '630x630+0+0', '+repage', '-resize', '110x110', ')']).flat();
magick('montage', ...crops, '-tile', '6x', '-geometry', '+10+10', '-background', '#ffffff', join(folder, 'slack.png'));
console.log(`\n${files.length} cards in ${folder}, with cards.png and slack.png`);

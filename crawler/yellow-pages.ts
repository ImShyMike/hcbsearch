// Merchant logos from Hack Club's yellow_pages (MIT): https://github.com/hackclub/yellow_pages
// Checks the repository's newest commit and, when it changed, stores every icon that reads at text size in
// merchant_icons with the merchant keys it fits. The site serves them from there.
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { sql } from '../src/lib/server/db';
import { merchantKey } from '../src/lib/merchant-name';

const REPO = 'hackclub/yellow_pages';
// Bigger icons are usually detailed drawings that don't read at 20px anyway.
const MAX_BYTES = 24_000;
// Wordmarks drawn wide inside a square box, so the box doesn't give them away: measured once in a browser
// (the drawn shape over 1.8 times as wide as tall), plus a few that only read as text. Unreadable at text size.
const WORDMARKS = new Set([
	'aliexpress', 'allegro', 'amazonpay', 'arduino', 'asda', 'autozone', 'boots', 'britishairways', 'browserless',
	'cloudflare', 'cloudways', 'coinbase', 'costcowholesale', 'creality', 'delta', 'easyjet', 'ebay', 'elegoo', 'fedex',
	'filament', 'first', 'fiverr', 'fluke', 'garmin', 'googlepay', 'grab', 'grubhub', 'iceland', 'ifttt', 'ikea',
	'intuit', 'ionos', 'kinsta', 'lenovo', 'netto', 'newegg', 'nintendo', 'oreilly', 'peakdesign', 'penny',
	'primevideo', 'publix', 'reebok', 'sandisk', 'skillshare', 'stubhub', 'tesco', 'tradingview', 'typeform', 'udemy',
	'venmo', 'wacom', 'wetransfer', 'zara', 'zomato', 'zoom'
]);
// The icons are served from this site, so only plain drawings get through.
const UNSAFE = /<script|<foreignObject|<!ENTITY|<!DOCTYPE[^>]*\[|\son[a-z]+\s*=|javascript:|(?:xlink:)?href\s*=\s*["'](?!#)/i;
const HEADERS = { 'user-agent': 'hcbsearch' };

/** The file name yellow_pages gives a merchant's icon. */
const fileOf = (name: string) => name.replace(/[ '-]/g, '').toLowerCase();

/** The icon fit to show, or null: too big, unsafe, or a wordmark. */
function clean(file: string, svg: string): string | null {
	const root = svg.match(/<svg\b[^>]*>/)?.[0];
	if (!root || svg.length > MAX_BYTES || UNSAFE.test(svg) || WORDMARKS.has(file)) return null;
	const box = root.match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/);
	if (box && Number(box[1]) / Number(box[2]) > 1.5) return null;
	// Some leave their shapes unfilled for the page to color in; on their own they need a fill.
	return svg.replace(root, root.replace(/\sfill="none"/, ''));
}

/** Refreshes merchant_icons when yellow_pages has a newer commit than `seen`. Returns the commit now stored. */
export async function refreshMerchantIcons(seen: string | null): Promise<{ sha: string; result: string }> {
	const head = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, {
		headers: { ...HEADERS, accept: 'application/vnd.github.sha' }
	});
	if (!head.ok) throw new Error(`GitHub answered ${head.status}`);
	const sha = (await head.text()).trim();
	if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('GitHub sent no commit');
	if (sha === seen) return { sha, result: 'no change' };

	const dir = await mkdtemp(join(tmpdir(), 'yellow-pages-'));
	try {
		const tarball = await fetch(`https://codeload.github.com/${REPO}/tar.gz/${sha}`, { headers: HEADERS });
		if (!tarball.ok) throw new Error(`download failed: ${tarball.status}`);
		await writeFile(join(dir, 'yp.tar.gz'), new Uint8Array(await tarball.arrayBuffer()));
		await $`tar -xzf ${join(dir, 'yp.tar.gz')} -C ${dir} --strip-components=1`.quiet();

		const iconDir = join(dir, 'lib/assets/icons');
		const icons = new Map<string, { svg: string; keys: Set<string> }>();
		let skipped = 0;
		for (const name of await readdir(iconDir)) {
			if (!name.endsWith('.svg')) continue;
			const file = name.slice(0, -4);
			const svg = clean(file, await readFile(join(iconDir, name), 'utf8'));
			if (!svg) {
				skipped++;
				continue;
			}
			// A merchant whose name is the file name gets it too; short ones ("go", "x") match too much.
			const keys = new Set<string>();
			const own = merchantKey(file);
			if (own && own.length >= 4) keys.add(own);
			icons.set(file, { svg, keys });
		}
		const listed = Bun.YAML.parse(await readFile(join(dir, 'lib/yellow_pages/merchants.yaml'), 'utf8')) as { name?: unknown }[];
		for (const m of listed) {
			if (typeof m.name !== 'string') continue;
			const key = merchantKey(m.name);
			if (key) icons.get(fileOf(m.name))?.keys.add(key);
		}

		const rows = [...icons].filter(([, i]) => i.keys.size).map(([file, i]) => ({ file, svg: i.svg, keys: [...i.keys] }));
		await sql.begin(async (tx) => {
			await tx`delete from merchant_icons`;
			for (let i = 0; i < rows.length; i += 500) await tx`insert into merchant_icons ${tx(rows.slice(i, i + 500), 'file', 'svg', 'keys')}`;
		});
		return { sha, result: `${rows.length} icons from ${sha.slice(0, 7)}, ${skipped} left out` };
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

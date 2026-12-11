// Which merchants have a logo from yellow_pages (stored by the worker), for every page to look names up in.
import { sql } from './db.ts';
import { kept } from './kept.ts';

/** Merchant key to icon file, for merchants that have card transactions. Small enough to send with each page. */
export const merchantIconMap = kept(60 * 60_000, async () => {
	const rows = await sql<{ key: string; file: string }[]>`
		select k as key, min(i.file) as file
		from merchant_icons i, unnest(i.keys) k
		where exists (select 1 from transactions t where t.type = 'card_charge' and t.merchant_key = k)
		group by k
	`.catch(() => []);
	return Object.fromEntries(rows.map((r) => [r.key, r.file])) as Record<string, string>;
});

/** One icon's drawing, or null. */
export async function merchantIconSvg(file: string): Promise<string | null> {
	const [row] = await sql<{ svg: string }[]>`select svg from merchant_icons where file = ${file}`;
	return row?.svg ?? null;
}

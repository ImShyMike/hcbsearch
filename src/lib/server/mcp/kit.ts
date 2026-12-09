// What every tool shares: registration with a queue, money in dollars, links to pages here,
// and finding an organization from whatever the model passes.
import type { McpServer } from '@modelcontextprotocol/server';
import type * as z from 'zod';
import { sql } from '../db.ts';
import { findOrg, type OrgRow } from '../orgs.ts';
import type { Day, Flow } from '../viz.ts';

/** A tool's answer when the input doesn't match anything. Shown to the model as an error. */
export class Miss extends Error {}

// A tool call can scan a lot of transactions, so only a few run at once and the rest wait their turn.
const AT_ONCE = 3;
const MAX_WAITING = 30;
let running = 0;
const waiting: (() => void)[] = [];

async function turn<T>(work: () => Promise<T>): Promise<T> {
	if (running >= AT_ONCE) {
		if (waiting.length >= MAX_WAITING) throw new Miss('Too many requests right now. Try again in a minute.');
		await new Promise<void>((go) => waiting.push(go));
	}
	running++;
	try {
		return await work();
	} finally {
		running--;
		waiting.shift()?.();
	}
}

/** Cents to dollars, to the cent. */
export const usd = (cents: number | null | undefined) => (cents === null || cents === undefined ? null : Math.round(cents) / 100);

/** Drops empty fields (null, false, empty lists) so rows stay short. */
export function compact<T extends Record<string, unknown>>(row: T): Partial<T> {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(row)) {
		if (v === null || v === undefined || v === false || v === '' || (Array.isArray(v) && v.length === 0)) continue;
		out[k] = v;
	}
	return out as Partial<T>;
}

export const day = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** Money of one kind (a transaction type), as the flow charts count it. */
export const flowRow = (f: Flow) => ({ kind: f.type, transactions: f.count, total_usd: usd(f.cents) });

/** One day of the per-day calendar. */
export const dayRow = (d: Day) => ({ date: d.date, transactions: d.count, in_usd: usd(d.inflow), out_usd: usd(d.outflow) });

export interface Kit {
	/** A full link to a page on this site. */
	link: (path: string) => string;
	tool: <S extends z.ZodObject>(name: string, title: string, description: string, input: S, run: (args: z.infer<S>) => Promise<unknown>) => void;
}

export function kit(server: McpServer, origin: string): Kit {
	return {
		link: (path) => origin + path,
		tool(name, title, description, input, run) {
			server.registerTool(
				name,
				{ title, description, inputSchema: input, annotations: { title, readOnlyHint: true, openWorldHint: false } },
				// The SDK types the arguments from the schema; the cast keeps `run` free of its generics.
				(async (args: z.infer<typeof input>) => {
					try {
						const data = await turn(() => run(args));
						return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
					} catch (e) {
						if (!(e instanceof Miss)) console.error(`mcp ${name}:`, e);
						const text = e instanceof Miss ? e.message : 'Something went wrong. Try again, or narrow the request.';
						return { isError: true, content: [{ type: 'text' as const, text }] };
					}
				}) as never
			);
		}
	};
}

/** A slug from an HCB link (hcb.hackclub.com/hq/transactions) or a link to an org page here. */
function slugFromLink(s: string) {
	let url: URL;
	try {
		url = new URL(s);
	} catch {
		return null;
	}
	const parts = url.pathname.split('/').filter(Boolean);
	if (url.hostname === 'hcb.hackclub.com') return parts[0] ?? null;
	return parts[0] === 'org' ? (parts[1] ?? null) : null;
}

/** An org by slug, `org_` ID, link or exact name. Not found is a Miss that points to search_orgs. */
export async function orgArg(input: string): Promise<OrgRow> {
	const v = input.trim();
	const slug = slugFromLink(v) ?? v;
	const org = (await findOrg(slug)) ?? (await findOrg(slug.toLowerCase()));
	if (org) return org;
	const [named] = await sql<{ slug: string }[]>`
		select slug from orgs where lower(name) = ${v.toLowerCase()} order by stale, balance_cents desc nulls last limit 1
	`;
	const byName = named && (await findOrg(named.slug));
	if (byName) return byName;
	throw new Miss(`No organization matches "${v}". Find it with search_orgs, then pass its slug.`);
}

/** A transaction's page here, or null without an ID. */
export const txnLink = (k: Kit, id: string | null | undefined) => (id ? k.link(`/txn/${id}`) : null);

/** A merchant's page here: every spelling of the name, or only this one with exact. */
export const merchantLink = (k: Kit, name: string, exact = false) => k.link(`/merchant/${encodeURIComponent(name)}${exact ? '?exact' : ''}`);

/** The short form of an org in lists. */
export const orgRef = (k: Kit, o: { slug: string; name: string; stale?: boolean }) =>
	compact({ slug: o.slug, name: o.name, url: k.link(`/org/${o.slug}`), no_longer_public: o.stale });

/** What the tools say about an org at the top of every answer about it. */
export function orgHead(k: Kit, o: OrgRow) {
	return compact({
		id: o.id,
		slug: o.slug,
		name: o.name,
		url: k.link(`/org/${o.slug}`),
		hcb_url: `https://hcb.hackclub.com/${o.slug}`,
		category: o.category,
		country: o.country,
		website: o.website,
		description: o.description,
		balance_usd: usd(o.balance_cents),
		total_raised_usd: usd(o.total_raised_cents),
		incoming_usd: o.incoming_balance_cents ? usd(o.incoming_balance_cents) : null,
		hcb_fee_owed_usd: o.fee_balance_cents && o.fee_balance_cents > 0 ? usd(o.fee_balance_cents) : null,
		frozen: o.frozen,
		created_at: day(o.created_at),
		/** No longer public on HCB; what's here is from when it was. */
		no_longer_public: o.stale,
		balance_checked_at: o.balance_checked_at,
		ledger_checked_at: o.txn_crawled_at,
		records_checked_at: o.objects_crawled_at
	});
}

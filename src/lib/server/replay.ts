// Everything the HCB replay animates: who spent money at which org on which day, and money moved between orgs.
// It's sent once, so it's packed: parallel arrays of numbers instead of one object per row, days as the gap since
// the row before, and people and orgs numbered busiest first so the numbers that repeat most are the shortest.
import { sql } from './db.ts';
import { kept } from './kept.ts';
import { COUNTED } from './viz.ts';

export interface Replay {
	/** The day the first gap in `events.dd` counts from, YYYY-MM-DD. */
	start: string;
	/** Category and country names that orgs point into. */
	categories: (string | null)[];
	countries: (string | null)[];
	/** Org i's name, page slug and its indexes into the lists above. */
	orgs: { name: string[]; slug: string[]; category: number[]; country: number[] };
	/** Person i's name, and their photo when they're busy enough to show one. */
	people: { name: string[]; photo: (string | null)[] };
	/** Person p spent money at org o, `dd` days after the row before (the first counts from `start`). */
	events: { dd: number[]; p: number[]; o: number[] };
	/** Org a moved c dollars to org b, `dd` days after the row before (the first counts from `start`). */
	transfers: { dd: number[]; a: number[]; b: number[]; c: number[] };
}

/** People with this many active days or more get a photo; the rest are dots. */
const PHOTO_DAYS = 8;

async function build(): Promise<string> {
	const [events, transfers] = await Promise.all([
		// Card grant spending only lives in HCB's activity feed, so those rows count too.
		sql<{ d: string; user_id: string; org_id: string }[]>`
			select distinct to_char(t.date, 'YYYY-MM-DD') as d, t.user_id, t.org_id from transactions t
			where t.user_id is not null and t.date is not null and ${COUNTED}
				and (t.source = 'ledger' or (t.source = 'feed' and t.card_grant_id is not null))
			order by 1
		`,
		sql<{ d: string; org_id: string; to_id: string; cents: number }[]>`
			select to_char(t.date, 'YYYY-MM-DD') as d, t.org_id, t.counterparty_org_id as to_id, (-t.amount_cents)::float8 as cents
			from transactions t
			where t.counterparty_org_id is not null and t.counterparty_org_id <> t.org_id and t.amount_cents < 0
				and t.date is not null and t.source = 'ledger' and ${COUNTED}
			order by 1
		`
	]);

	// Busiest first: how often each org and person shows up.
	const orgUses = new Map<string, number>();
	const userDays = new Map<string, number>();
	const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
	for (const e of events) {
		bump(orgUses, e.org_id);
		bump(userDays, e.user_id);
	}
	for (const t of transfers) {
		bump(orgUses, t.org_id);
		bump(orgUses, t.to_id);
	}
	const orgIds = [...orgUses].sort((a, b) => b[1] - a[1]).map(([id]) => id);
	const userIds = [...userDays].sort((a, b) => b[1] - a[1]).map(([id]) => id);

	const [orgRows, userRows] = await Promise.all([
		sql<{ id: string; name: string; slug: string; category: string | null; country_code: string | null }[]>`
			select id, name, slug, category, country_code from orgs where id = any(${orgIds})
		`,
		sql<{ id: string; full_name: string | null; photo: string | null }[]>`select id, full_name, photo from users where id = any(${userIds})`
	]);
	const orgById = new Map(orgRows.map((o) => [o.id, o]));
	const userById = new Map(userRows.map((u) => [u.id, u]));

	const categories: (string | null)[] = [];
	const countries: (string | null)[] = [];
	const indexIn = (list: (string | null)[], v: string | null) => {
		const i = list.indexOf(v);
		return i >= 0 ? i : list.push(v) - 1;
	};

	const orgAt = new Map<string, number>();
	const orgs: Replay['orgs'] = { name: [], slug: [], category: [], country: [] };
	for (const id of orgIds) {
		const o = orgById.get(id);
		if (!o) continue;
		orgAt.set(id, orgs.name.length);
		orgs.name.push(o.name);
		orgs.slug.push(o.slug);
		orgs.category.push(indexIn(categories, o.category));
		orgs.country.push(indexIn(countries, o.country_code));
	}
	const personAt = new Map<string, number>();
	const people: Replay['people'] = { name: [], photo: [] };
	for (const id of userIds) {
		const u = userById.get(id);
		if (!u) continue;
		personAt.set(id, people.name.length);
		people.name.push(u.full_name ?? 'Someone');
		people.photo.push((userDays.get(id) ?? 0) >= PHOTO_DAYS ? u.photo : null);
	}

	const start = [events[0]?.d, transfers[0]?.d].filter(Boolean).sort()[0] ?? new Date().toISOString().slice(0, 10);
	const dayOf = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);

	const out: Replay = { start, categories, countries, orgs, people, events: { dd: [], p: [], o: [] }, transfers: { dd: [], a: [], b: [], c: [] } };
	let last = 0;
	for (const e of events) {
		const o = orgAt.get(e.org_id);
		const p = personAt.get(e.user_id);
		if (o === undefined || p === undefined) continue;
		const d = dayOf(e.d);
		out.events.dd.push(d - last);
		out.events.p.push(p);
		out.events.o.push(o);
		last = d;
	}
	last = 0;
	for (const t of transfers) {
		const a = orgAt.get(t.org_id);
		const b = orgAt.get(t.to_id);
		if (a === undefined || b === undefined) continue;
		const d = dayOf(t.d);
		out.transfers.dd.push(d - last);
		out.transfers.a.push(a);
		out.transfers.b.push(b);
		out.transfers.c.push(Math.round(t.cents / 100));
		last = d;
	}
	return JSON.stringify(out);
}

/** The replay as JSON, ready to send. Building it reads every transaction, so it's kept for an hour. */
export const replayJson = kept(60 * 60_000, build);

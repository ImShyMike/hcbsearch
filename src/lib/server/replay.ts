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
	/** Org i's name, page slug, its indexes into the lists above, and the day money first moved there. */
	orgs: { name: string[]; slug: string[]; category: number[]; country: number[]; born: number[] };
	/** Person i's name, and their photo when they're busy enough to show one. */
	people: { name: string[]; photo: (string | null)[] };
	/** Person p spent money at org o, `dd` days after the row before (the first counts from `start`). */
	events: { dd: number[]; p: number[]; o: number[] };
	/** Org a moved c dollars to org b, `dd` days after the row before (the first counts from `start`). */
	transfers: { dd: number[]; a: number[]; b: number[]; c: number[] };
	/** Big moments found in the data: a name shown beside the orgs it's about, from day `d` (from `start`). */
	moments: { d: number; text: string; orgs: number[] }[];
	/** Moments for all of HCB, from its own announcements. */
	news: { d: number; text: string }[];
}

/** HCB's own milestones, from its announcements. Shown on their day, apart from any org. */
const HISTORY = [
	// Slack #announcements, 2018-06-28: Hack Club Bank posted to Hacker News and Product Hunt.
	{ date: '2018-06-28', text: 'Hack Club Bank launches' },
	// Slack and Hack Club on Twitter, 2020-05-18: "New on Hack Club Bank: Transparency Mode".
	{ date: '2020-05-18', text: 'Transparency Mode' },
	// changelog.hcb.hackclub.com/hack-club-bank-is-now-hcb-273207, posted 2023-08-31.
	{ date: '2023-08-31', text: 'Hack Club Bank becomes HCB' },
	// changelog.hcb.hackclub.com/reimbursements-289630: "Starting today".
	{ date: '2024-04-02', text: 'Reimbursements' },
	// hackclub.com/fiscal-sponsorship/open-source, 2025-03-29.
	{ date: '2025-03-29', text: 'HCB goes open source' }
];

/** A family of orgs needs this many members, a program this many first-time spenders, to get a caption. */
const FAMILY_MIN = 25;
const PROGRAM_MIN = 100;
/** A caption shows when its family or program reaches this share of its final size: the wave starting. */
const WAVE_AT = 0.15;
/** First words too common to mean a shared event or program. */
const GENERIC = new Set(
	'the a an team frc ftc fll vex first hack hackclub club clubs project robotics ysws code school high community friends open new st san saint north south east west the of for and center foundation fund'.split(' ')
);

/** What a group of names starts with, word for word, leaving out years and anything after a dash: "Argosy Grant". */
function sharedStart(names: string[]) {
	const split = names.map((n) => n.split(/\s+/).filter((w) => !/^\d{4}$/.test(w)));
	const out: string[] = [];
	for (let i = 0; i < split[0].length; i++) {
		const w = split[0][i];
		if (!split.every((s) => s[i] === w)) break;
		out.push(w);
	}
	return out
		.join(' ')
		.split(/\s+[-–—|:]\s*/)[0]
		.replace(/[\s\-–—:|,]+$/, '');
}

/** The day a sorted list of days reaches a share of its length. */
const reachDay = (days: number[], share: number) => days[Math.max(0, Math.ceil(days.length * share) - 1)];

/**
 * Captions for the replay. Orgs named alike that appear together are an event series or grant round
 * (Counterspell, Campfire, "2026 Argosy Grant"); an org where lots of people spent money for the first time in a
 * burst is a program that brought them in (High Seas, Blueprint). Steady trickles over years don't count.
 */
function findMoments(orgNames: string[], born: number[], firstOrgOf: number[], firstDayOf: number[]): Replay['moments'] {
	const moments: Replay['moments'] = [];

	const families = new Map<string, number[]>();
	orgNames.forEach((name, o) => {
		if (born[o] === Number.MAX_SAFE_INTEGER) return;
		const word = name.split(/\s+/).find((w) => !/^\d{4}$/.test(w)) ?? '';
		const key = word.toLowerCase().replace(/[^a-z0-9]/g, '');
		if (key.length < 3 || GENERIC.has(key)) return;
		families.set(key, [...(families.get(key) ?? []), o]);
	});
	for (const [key, orgs] of families) {
		if (orgs.length < FAMILY_MIN) continue;
		const days = orgs.map((o) => born[o]).sort((a, b) => a - b);
		// When the spelling differs (Argosy, ARGOSY), the most common one names the family.
		const spellings = new Map<string, number>();
		for (const o of orgs) {
			const w = orgNames[o].split(/\s+/).find((x) => !/^\d{4}$/.test(x))!.replace(/[^\p{L}\p{N}]+$/u, '');
			spellings.set(w, (spellings.get(w) ?? 0) + 1);
		}
		const common = [...spellings].sort((a, b) => b[1] - a[1])[0][0];
		const name = sharedStart(orgs.map((o) => orgNames[o])) || common;
		moments.push({ d: reachDay(days, WAVE_AT), text: name, orgs });
	}

	const byOrg = new Map<number, number[]>();
	firstOrgOf.forEach((o, p) => byOrg.set(o, [...(byOrg.get(o) ?? []), firstDayOf[p]]));
	for (const [o, list] of byOrg) {
		if (list.length < PROGRAM_MIN) continue;
		const days = list.sort((a, b) => a - b);
		// A wave, not a trickle: the busiest 60 days hold a fifth of everyone.
		let best = 0;
		for (let i = 0, j = 0; i < days.length; i++) {
			while (days[i] - days[j] > 60) j++;
			best = Math.max(best, i - j + 1);
		}
		if (best < days.length * 0.2) continue;
		const name = orgNames[o].replace(/^YSWS\s*[-–—:]\s*/i, '').replace(/\s*[-–—]\s*YSWS$/i, '');
		moments.push({ d: reachDay(days, WAVE_AT), text: name, orgs: [o] });
	}
	return moments.sort((a, b) => a.d - b.d);
}

/** People with this many active days or more get a photo; the rest are dots. */
const PHOTO_DAYS = 8;

async function build(): Promise<string> {
	const [events, transfers, firsts] = await Promise.all([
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
		`,
		// Most early transactions aren't tied to a person, so an org shows up the first day any money moves there.
		sql<{ org_id: string; d: string }[]>`
			select t.org_id, to_char(min(t.date), 'YYYY-MM-DD') as d from transactions t
			where t.date is not null and t.source = 'ledger' and ${COUNTED}
			group by 1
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
	for (const f of firsts) if (!orgUses.has(f.org_id)) orgUses.set(f.org_id, 0);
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
	const orgs: Replay['orgs'] = { name: [], slug: [], category: [], country: [], born: [] };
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

	const start = [events[0]?.d, transfers[0]?.d, ...firsts.map((f) => f.d)].filter(Boolean).sort()[0] ?? new Date().toISOString().slice(0, 10);
	const dayOf = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);

	const out: Replay = {
		start,
		categories,
		countries,
		orgs,
		people,
		events: { dd: [], p: [], o: [] },
		transfers: { dd: [], a: [], b: [], c: [] },
		moments: [],
		news: HISTORY.map((h) => ({ d: dayOf(h.date), text: h.text }))
	};
	const born = Array<number>(orgs.name.length).fill(Number.MAX_SAFE_INTEGER);
	for (const f of firsts) {
		const o = orgAt.get(f.org_id);
		if (o !== undefined) born[o] = dayOf(f.d);
	}
	const firstOrgOf = Array<number>(people.name.length).fill(-1);
	const firstDayOf = Array<number>(people.name.length).fill(0);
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
		born[o] = Math.min(born[o], d);
		if (firstOrgOf[p] < 0) {
			firstOrgOf[p] = o;
			firstDayOf[p] = d;
		}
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
		born[a] = Math.min(born[a], d);
		born[b] = Math.min(born[b], d);
	}
	orgs.born.push(...born);
	const seen = firstOrgOf.map((o, p) => [o, p]).filter(([o]) => o >= 0);
	out.moments = findMoments(
		orgs.name,
		born,
		seen.map(([o]) => o),
		seen.map(([, p]) => firstDayOf[p])
	);
	return JSON.stringify(out);
}

/** The replay as JSON, ready to send. Building it reads every transaction, so it's kept for an hour. */
export const replayJson = kept(60 * 60_000, build);

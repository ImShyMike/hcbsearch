// Everything the HCB replay animates: who spent money at which org on which day, and money moved between orgs.
// It's sent once, so it's packed: parallel arrays of numbers instead of one object per row, days as the gap since
// the row before, and people and orgs numbered busiest first so the numbers that repeat most are the shortest.
import { sql } from './db.ts';
import { kept } from './kept.ts';
import { COUNTED } from './viz.ts';

export interface Replay {
	/** The day the first gap in `events.dd` counts from, YYYY-MM-DD. */
	start: string;
	/** Category and country names that orgs point into. A satellite event's "country" is its program, as `@Name`. */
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
	/** Org o's balance reached level l, `dd` days after the row before: 0 is empty, then one level per doubling from $1. */
	sizes: { dd: number[]; o: number[]; l: number[] };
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

/** How many of a sorted list of days fit in the busiest window this many days long. */
function busiest(days: number[], span: number) {
	let best = 0;
	for (let i = 0, j = 0; i < days.length; i++) {
		while (days[i] - days[j] > span) j++;
		best = Math.max(best, i - j + 1);
	}
	return best;
}

/** A grant round needs this many orgs funded by it first. */
const ROUND_MIN = 40;

/**
 * Grant rounds: lots of orgs whose first money in was the same grant, landing within a couple of months
 * (Winter Hardware Wonderland, the 2023 Argosy grants). Grants over years, like hackathon grants, don't count.
 */
function grantRounds(fundedBy: (string | null)[], fundedOn: number[], born: number[]) {
	const byMemo = new Map<string, number[]>();
	fundedBy.forEach((memo, o) => {
		// "Transfer from X Grants" is money from another org, which parents and name families already cover.
		if (!memo || !/\bgrants?\b/i.test(memo) || /^transfer\b/i.test(memo) || born[o] === Number.MAX_SAFE_INTEGER) return;
		byMemo.set(memo, [...(byMemo.get(memo) ?? []), o]);
	});
	const out: { name: string; orgs: number[]; days: number[] }[] = [];
	for (const [memo, orgs] of byMemo) {
		if (orgs.length < ROUND_MIN) continue;
		// Dated by the grant itself: lots of teams were on HCB well before theirs.
		const days = orgs.map((o) => fundedOn[o]).sort((a, b) => a - b);
		if (busiest(days, 60) < days.length / 2) continue;
		const name = memo
			.replace(/\b(grants?|from|foundation)\b/gi, ' ')
			.replace(/\s+/g, ' ')
			.trim();
		if (name) out.push({ name, orgs, days });
	}
	return out;
}

/** Names a group of orgs after them: the most common first word (years and "[Archived]" dropped), then as many
 * words as all of those share. */
function groupName(names: string[]) {
	const clean = names.map((n) =>
		n
			.replace(/^\[[^\]]*\]\s*/, '')
			.replace(/^\d{4}\s+/, '')
			.trim()
	);
	const firsts = new Map<string, number>();
	for (const n of clean) firsts.set(n.split(/\s+/)[0], (firsts.get(n.split(/\s+/)[0]) ?? 0) + 1);
	const top = [...firsts].sort((a, b) => b[1] - a[1])[0][0];
	return sharedStart(clean.filter((n) => n.split(/\s+/)[0] === top)) || top;
}

/** A grant program needs this many orgs under it to get its own branch. */
const BRANCH_MIN = 20;

/** The day a sorted list of days reaches a share of its length. */
const reachDay = (days: number[], share: number) => days[Math.max(0, Math.ceil(days.length * share) - 1)];

/**
 * Captions for the replay. Orgs named alike that appear together are an event series or grant round
 * (Counterspell, Campfire, "2026 Argosy Grant"); an org where lots of people spent money for the first time in a
 * burst is a program that brought them in (High Seas, Blueprint). Steady trickles over years don't count.
 */
function findMoments(
	orgNames: string[],
	born: number[],
	firstOrgOf: number[],
	firstDayOf: number[],
	fundedBy: (string | null)[],
	fundedOn: number[]
): Replay['moments'] {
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

	const inFamily = new Set(moments.flatMap((m) => m.orgs));
	for (const r of grantRounds(fundedBy, fundedOn, born)) {
		// Already shown as a name family (the 2026 Argosy grants): one label is plenty.
		if (r.orgs.filter((o) => inFamily.has(o)).length > r.orgs.length * 0.3) continue;
		moments.push({ d: reachDay(r.days, WAVE_AT), text: r.name, orgs: r.orgs });
	}

	const byOrg = new Map<number, number[]>();
	firstOrgOf.forEach((o, p) => byOrg.set(o, [...(byOrg.get(o) ?? []), firstDayOf[p]]));
	for (const [o, list] of byOrg) {
		if (list.length < PROGRAM_MIN) continue;
		const days = list.sort((a, b) => a - b);
		// A wave, not a trickle: the busiest 60 days hold a fifth of everyone.
		if (busiest(days, 60) < days.length * 0.2) continue;
		const name = orgNames[o].replace(/^YSWS\s*[-–—:]\s*/i, '').replace(/\s*[-–—]\s*YSWS$/i, '');
		moments.push({ d: reachDay(days, WAVE_AT), text: name, orgs: [o] });
	}
	return moments.sort((a, b) => a.d - b.d);
}

/** People with this many active days or more get a photo; the rest are dots. */
const PHOTO_DAYS = 8;

async function build(): Promise<string> {
	const [events, transfers, firsts, funding, levels] = await Promise.all([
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
		`,
		// What each org's first money in was, for grant rounds. Emoji and punctuation dropped.
		sql<{ org_id: string; d: string; memo: string }[]>`
			select distinct on (t.org_id) t.org_id, to_char(t.date, 'YYYY-MM-DD') as d,
				trim(regexp_replace(t.memo, '[^[:alnum:][:space:]''&-]', '', 'g')) as memo
			from transactions t
			where t.source = 'ledger' and ${COUNTED} and t.amount_cents > 0 and t.date is not null
			order by t.org_id, t.date, t.id
		`,
		// Each org's running balance, only on the days it crosses a doubling.
		sql<{ d: string; org_id: string; l: number }[]>`
			with daily as (
				select t.org_id, t.date, sum(t.amount_cents) as cents from transactions t
				where t.source = 'ledger' and t.date is not null and ${COUNTED}
				group by 1, 2
			), lvl as (
				select org_id, date, case when bal < 100 then 0 else floor(log(2, bal / 100.0))::int + 1 end as l
				from (select org_id, date, sum(cents) over (partition by org_id order by date) as bal from daily) r
			)
			select to_char(date, 'YYYY-MM-DD') as d, org_id, l from (
				select *, lag(l) over (partition by org_id order by date) as prev from lvl
			) x where prev is distinct from l
			order by date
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

	const [orgRows, userRows, programRows, rootRows, yswsRows] = await Promise.all([
		// Orgs that sit under a Hack Club HQ org on HCB (Haven, Daydream, Campfire...) are its satellite events,
		// whatever category they picked, so they get a branch of their own.
		sql<{ id: string; name: string; slug: string; category: string | null; country_code: string | null }[]>`
			select o.id, o.name, o.slug, o.country_code,
				case when o.category is distinct from 'hack_club_hq' and exists (
					select 1 from org_parents x join orgs p on p.id = x.parent_id
					where x.id = o.id and p.category = 'hack_club_hq'
				) then 'satellite_event'
				when o.category = 'nonprofit' and o.name ~* '\\m(frc|ftc|fll)\\M|robotic|^(team\\s*)?#?\\d{1,5}(\\s|$)' then 'robotics_team'
				else o.category end as category
			from orgs o where o.id = any(${orgIds})
		`,
		sql<{ id: string; full_name: string | null; photo: string | null }[]>`select id, full_name, photo from users where id = any(${userIds})`,
		// Each satellite event's program: its HQ parent, rolled up through parents named alike
		// (Campfire Africa - Josias is part of Campfire; YSWS - Haven is not part of YSWS).
		sql<{ id: string; program: string }[]>`
			with recursive up as (
				select x.id as org, p.id as pid, regexp_replace(p.name, '^YSWS[[:space:]]*-[[:space:]]*', '') as pname, 0 as lvl
				from org_parents x join orgs p on p.id = x.parent_id
				where p.category = 'hack_club_hq' and x.id = any(${orgIds})
				union all
				select u.org, g.id, regexp_replace(g.name, '^YSWS[[:space:]]*-[[:space:]]*', ''), u.lvl + 1
				from up u join org_parents y on y.id = u.pid join orgs g on g.id = y.parent_id
				where g.category = 'hack_club_hq' and u.lvl < 4
					and split_part(regexp_replace(g.name, '^YSWS[[:space:]]*-[[:space:]]*', ''), ' ', 1) = split_part(u.pname, ' ', 1)
			)
			select distinct on (org) org as id, pid as program from up order by org, lvl desc
		`,
		// Every org's topmost parent, for grant programs that hand out orgs (the Argosy and FTCSIM grants).
		sql<{ id: string; root: string; root_category: string | null }[]>`
			with recursive up as (
				select x.id as org, x.parent_id as pid, 0 as lvl from org_parents x where x.id = any(${orgIds})
				union all
				select u.org, y.parent_id, u.lvl + 1 from up u join org_parents y on y.id = u.pid where u.lvl < 6
			)
			select distinct on (u.org) u.org as id, u.pid as root, r.category as root_category
			from up u join orgs r on r.id = u.pid
			order by u.org, u.lvl desc
		`,
		// HQ's YSWS budgets: the org named YSWS and everything under it, however deep.
		sql<{ id: string }[]>`
			with recursive down as (
				select id from orgs where name = 'YSWS' and category = 'hack_club_hq'
				union
				select x.id from org_parents x join down d on x.parent_id = d.id
			)
			select id from down where id = any(${orgIds})
		`
	]);
	const orgById = new Map(orgRows.map((o) => [o.id, o]));
	const userById = new Map(userRows.map((u) => [u.id, u]));

	const categories: (string | null)[] = [];
	const countries: (string | null)[] = [];
	const indexIn = (list: (string | null)[], v: string | null) => {
		const i = list.indexOf(v);
		return i >= 0 ? i : list.push(v) - 1;
	};

	// Programs are named after their events (Build Guild, not Blueprint): the most common first word of the
	// event names, then as many words as all of those share. Programs named the same (two Campfire parents) merge.
	const kidsOf = new Map<string, string[]>();
	for (const r of programRows) {
		const o = orgById.get(r.id);
		if (o?.category === 'satellite_event') kidsOf.set(r.program, [...(kidsOf.get(r.program) ?? []), o.name]);
	}
	const programName = new Map<string, string>();
	for (const [pid, names] of kidsOf) programName.set(pid, groupName(names));
	// Same first word, same program: the biggest one's name wins.
	const byFirst = new Map<string, string>();
	for (const [pid, name] of [...programName].sort((a, b) => kidsOf.get(b[0])!.length - kidsOf.get(a[0])!.length)) {
		const first = name.split(/\s+/)[0].toLowerCase();
		if (!byFirst.has(first)) byFirst.set(first, name);
		programName.set(pid, byFirst.get(first)!);
	}
	const programOf = new Map(programRows.map((r) => [r.id, programName.get(r.program)]));

	const orgAt = new Map<string, number>();
	const orgs: Replay['orgs'] = { name: [], slug: [], category: [], country: [], born: [] };
	for (const id of orgIds) {
		const o = orgById.get(id);
		if (!o) continue;
		orgAt.set(id, orgs.name.length);
		orgs.name.push(o.name);
		orgs.slug.push(o.slug);
		orgs.category.push(indexIn(categories, o.category));
		const program = o.category === 'satellite_event' ? programOf.get(id) : undefined;
		orgs.country.push(indexIn(countries, program ? `@${program}` : o.country_code));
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

	// Grant programs get a branch each instead of piling into one giant "no country" cluster: orgs under the same
	// non-HQ parent (FTCSIM Grants 2026), then orgs first funded by the same grant round (Winter Hardware Wonderland).
	const grouped = new Set<number>();
	const grantees = new Set([categories.indexOf('nonprofit'), categories.indexOf('robotics_team')]);
	const branch = (members: number[], name: string) => {
		const k = indexIn(countries, `@${name}`);
		for (const o of members) {
			// Grant holders and robotics teams (a team from a grant round still sits under Robotics teams, in
			// that round's branch); hackathons and the rest keep their own branch.
			if (grouped.has(o) || !grantees.has(orgs.category[o])) continue;
			orgs.country[o] = k;
			grouped.add(o);
		}
	};
	const underRoot = new Map<string, number[]>();
	for (const r of rootRows) {
		const o = orgAt.get(r.id);
		if (o === undefined || r.root_category === 'hack_club_hq') continue;
		underRoot.set(r.root, [...(underRoot.get(r.root) ?? []), o]);
	}
	for (const members of underRoot.values()) {
		if (members.length >= BRANCH_MIN) branch(members, groupName(members.map((o) => orgs.name[o])));
	}
	// The YSWS budgets get a branch of their own under HQ, instead of an unnamed "no country" blob.
	const hq = categories.indexOf('hack_club_hq');
	const ysws = indexIn(countries, '@YSWS');
	for (const r of yswsRows) {
		const o = orgAt.get(r.id);
		if (o !== undefined && orgs.category[o] === hq) orgs.country[o] = ysws;
	}

	const out: Replay = {
		start,
		categories,
		countries,
		orgs,
		people,
		events: { dd: [], p: [], o: [] },
		transfers: { dd: [], a: [], b: [], c: [] },
		sizes: { dd: [], o: [], l: [] },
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
	last = 0;
	for (const v of levels) {
		const o = orgAt.get(v.org_id);
		if (o === undefined) continue;
		const d = dayOf(v.d);
		out.sizes.dd.push(d - last);
		out.sizes.o.push(o);
		out.sizes.l.push(v.l);
		last = d;
	}
	const seen = firstOrgOf.map((o, p) => [o, p]).filter(([o]) => o >= 0);
	const fundedBy = Array<string | null>(orgs.name.length).fill(null);
	const fundedOn = Array<number>(orgs.name.length).fill(0);
	for (const f of funding) {
		const o = orgAt.get(f.org_id);
		if (o === undefined) continue;
		fundedBy[o] = f.memo;
		fundedOn[o] = dayOf(f.d);
	}
	for (const r of grantRounds(fundedBy, fundedOn, born)) branch(r.orgs, r.name);
	out.moments = findMoments(
		orgs.name,
		born,
		seen.map(([o]) => o),
		seen.map(([, p]) => firstDayOf[p]),
		fundedBy,
		fundedOn
	);
	return JSON.stringify(out);
}

/** The replay as JSON, ready to send. Building it reads every transaction, so it's kept for an hour. */
export const replayJson = kept(60 * 60_000, build);

/** The headline numbers for the replay page, from the same build so they always match what plays. */
export const replayFigures = kept(60 * 60_000, async () => {
	const r = JSON.parse(await replayJson()) as Replay;
	return { orgs: r.orgs.name.length, people: r.people.name.length, transfers: r.transfers.a.length, start: r.start };
});

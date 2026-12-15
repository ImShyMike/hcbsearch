<script lang="ts">
	// HCB as a growing tree, in the spirit of Gource: HCB in the middle, a branch per category, a branch per country
	// under each, and every organization as a dot that appears the first time money moves there. People fly to the
	// org they spend at, with a beam, and drift away when they go quiet; money moved between orgs flies as a spark.
	// The busiest people show their photo and name. Drawn on a canvas, one frame at a time.
	import { onMount, untrack } from 'svelte';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import { count } from '#lib/format.ts';
	import { img } from '#lib/image.ts';
	import type { Replay } from '#lib/server/replay.ts';
	import { Batch, DOT, LINE, ReplayGl, SPRITE, dot as glDot, line as glLine, rgb } from '#lib/replayGl.ts';

	let { data }: { data: Replay } = $props();

	// Categories biggest first get the validated dark palette's slots in order; each sits on its own labeled
	// branch, so color is never the only way to tell them apart.
	const CATEGORY_ORDER = ['nonprofit', 'robotics_team', 'hack_club_hq', 'hackathon', 'hack_club', 'climate', 'satellite_event'];
	const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9a6cf0'];
	const OTHER = 5; // categories without a slot share climate's green
	const CATEGORY_NAMES: Record<string, string> = {
		nonprofit: 'Nonprofits',
		robotics_team: 'Robotics teams',
		hack_club_hq: 'Hack Club HQ',
		hackathon: 'Hackathons',
		hack_club: 'Hack Clubs',
		climate: 'Climate',
		satellite_event: 'Satellite events'
	};
	// Auto steps through all of these; the buttons offer 1×, 4× and 16×.
	const SPEEDS = [
		{ label: '1×', days: 7 },
		{ label: '2×', days: 15 },
		{ label: '4×', days: 30 },
		{ label: '8×', days: 60 },
		{ label: '16×', days: 120 },
		{ label: '32×', days: 240 }
	];
	const MANUAL = [0, 2, 4];
	const IDLE_DAYS = 21; // people fade out after this long without spending
	const PHOTOS = 60; // the busiest people on screen show their photo
	const NAMES = 6; // and the busiest few their name
	const FILE_GAP = 5; // world units between orgs in a branch's cluster
	const ORG_R = 1.8; // an org dot's radius in world units, at normal size
	const STAGE = '#161519';

	// Unpacking: days from gaps, and the day each org first shows up.
	const absolute = (dd: number[]) => {
		let d = 0;
		return dd.map((g) => (d += g));
	};
	// Read once: a replay doesn't change under itself.
	const ev = untrack(() => ({ d: absolute(data.events.dd), p: data.events.p, o: data.events.o }));
	const tr = untrack(() => ({ d: absolute(data.transfers.dd), a: data.transfers.a, b: data.transfers.b, c: data.transfers.c }));
	const sz = untrack(() => ({ d: absolute(data.sizes.dd), o: data.sizes.o, l: data.sizes.l }));
	const lastDay = Math.max(ev.d.at(-1) ?? 0, tr.d.at(-1) ?? 0);
	const t0 = untrack(() => Date.parse(`${data.start}T00:00:00Z`));
	const dateOf = (day: number) => new Date(t0 + Math.floor(day) * 86_400_000);
	const fmtDate = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
	const regions = new Intl.DisplayNames(['en'], { type: 'region' });
	const countryName = (code: string | null) => {
		if (!code) return 'Other';
		if (code.startsWith('@')) return code.slice(1); // a satellite event's program
		try {
			return regions.of(code) ?? code;
		} catch {
			return code;
		}
	};
	const catSlot = (ci: number) => {
		const slug = data.categories[ci];
		const i = slug ? CATEGORY_ORDER.indexOf(slug) : -1;
		return i >= 0 ? i : OTHER;
	};
	const catName = (ci: number) => {
		const slug = data.categories[ci];
		return slug ? (CATEGORY_NAMES[slug] ?? slug.replace(/_/g, ' ')) : 'Other';
	};

	// The tree. Branches (dirs) move under a small physics simulation; orgs sit in a sunflower pattern around
	// their branch's center, so a branch's size follows its org count.
	interface Dir {
		parent: Dir | null;
		x: number;
		y: number;
		vx: number;
		vy: number;
		files: number[];
		r: number;
		label: string;
		color: string;
		depth: number;
		/** A category's spoke direction. */
		angle?: number;
	}
	let root: Dir;
	let dirs: Dir[] = [];
	let dirByKey = new Map<string, Dir>();
	let orgDir: (Dir | null)[] = [];
	let orgSlot: number[] = [];
	// Where each org sits relative to its cluster's middle, worked out once when it joins.
	let orgDx: Float64Array;
	let orgDy: Float64Array;
	let orgHeat: Float32Array;
	let orgLevel: Uint8Array;
	/** How much bigger than usual an org's dot is: a $1k balance is normal, and it doubles every 16 times more. */
	const orgScale = (o: number) => (orgLevel[o] ? Math.min(8, Math.max(0.5, 2 ** ((orgLevel[o] - 10) / 4))) : 0.5);

	function resetTree() {
		root = { parent: null, x: 0, y: 0, vx: 0, vy: 0, files: [], r: 30, label: 'HCB', color: '#ffffff', depth: 0 };
		dirs = [root];
		dirByKey = new Map();
		orgDir = Array(data.orgs.name.length).fill(null);
		orgSlot = Array(data.orgs.name.length).fill(0);
		orgDx = new Float64Array(data.orgs.name.length);
		orgDy = new Float64Array(data.orgs.name.length);
		orgHeat = new Float32Array(data.orgs.name.length);
		orgLevel = new Uint8Array(data.orgs.name.length);
	}

	function dirFor(o: number): Dir {
		const ci = data.orgs.category[o];
		const ki = data.orgs.country[o];
		const color = PALETTE[catSlot(ci)];
		let cat = dirByKey.get(`c${ci}`);
		if (!cat) {
			const a = spokeAngle(ci);
			cat = { parent: root, x: Math.cos(a) * 80, y: Math.sin(a) * 80, vx: 0, vy: 0, files: [], r: 20, label: catName(ci), color, depth: 1, angle: a };
			dirs.push(cat);
			dirByKey.set(`c${ci}`, cat);
		}
		let country = dirByKey.get(`c${ci}k${ki}`);
		if (!country) {
			const away = Math.atan2(cat.y, cat.x) + (Math.random() - 0.5) * 1.2;
			country = {
				parent: cat,
				x: cat.x + Math.cos(away) * 50,
				y: cat.y + Math.sin(away) * 50,
				vx: 0,
				vy: 0,
				files: [],
				r: 8,
				label: countryName(data.countries[ki]),
				color,
				depth: 2
			};
			dirs.push(country);
			dirByKey.set(`c${ci}k${ki}`, country);
		}
		return country;
	}

	function place(o: number) {
		if (orgDir[o]) return;
		const dir = dirFor(o);
		orgSlot[o] = dir.files.length;
		dir.files.push(o);
		orgDir[o] = dir;
		respace(dir);
		calm = 0;
		settle = 0;
		layout++;
	}

	const GOLDEN = Math.PI * (3 - Math.sqrt(5));
	/** Lays a cluster's orgs on a spiral, each taking room for its dot's size, and sizes the cluster to fit. */
	function respace(dir: Dir) {
		let area = 0;
		dir.files.forEach((o, k) => {
			const w = ((ORG_R * orgScale(o) + FILE_GAP - ORG_R) / FILE_GAP) ** 2;
			const r = FILE_GAP * Math.sqrt(area + w / 2);
			area += w;
			orgDx[o] = Math.cos(k * GOLDEN) * r;
			orgDy[o] = Math.sin(k * GOLDEN) * r;
		});
		dir.r = FILE_GAP * Math.sqrt(area) + 8;
	}
	function orgPos(o: number): [number, number] {
		const dir = orgDir[o]!;
		return [dir.x + orgDx[o], dir.y + orgDy[o]];
	}

	// Categories sit on fixed spokes around HCB, as far out as their countries need; countries fan out past their
	// category and push each other apart, so clusters never sit on top of each other.
	const spokes = untrack(() => [...new Set(data.orgs.category)].sort((a, b) => catSlot(a) - catSlot(b)));
	const spokeAngle = (ci: number) => -Math.PI / 2 + spokes.indexOf(ci) * ((Math.PI * 2) / spokes.length);

	/** Moves the branches; returns how far the furthest one went, so a settled tree can stop. */
	function simulate(steps: number) {
		const px = dirs.map((d) => d.x);
		const py = dirs.map((d) => d.y);
		// The stage is wider than tall, so the tree is too: spokes sit on an ellipse, and branches drift toward
		// the middle line so they spread sideways instead of piling up and down.
		const wide = Math.max(1, Math.min(2.4, width / (height || 1) || 1.6));
		const kx = wide;
		const ky = wide ** -0.5;
		const span = new Map<Dir, number>();
		for (const d of dirs) if (d.depth === 2) span.set(d.parent!, (span.get(d.parent!) ?? 0) + (d.r + 16) ** 2);
		for (const d of dirs) {
			if (d.depth !== 1) continue;
			const a = d.angle ?? Math.atan2(d.y, d.x);
			const far = root.r + 60 + Math.sqrt(span.get(d) ?? 0) * 0.8;
			d.x += (Math.cos(a) * far * kx - d.x) * 0.1;
			d.y += (Math.sin(a) * far * ky - d.y) * 0.1;
		}
		// Overlaps are checked in order of x, and a cluster stops looking once the next one is further right
		// than anything could touch it.
		let maxR = 0;
		for (const d of dirs) maxR = Math.max(maxR, d.r);
		const byX = dirs.slice();
		for (let s = 0; s < steps; s++) {
			for (const d of dirs) {
				if (d.depth !== 2) continue;
				const p = d.parent!;
				// Pulled to a point just past the category, away from HCB, leaning sideways on a wide stage.
				const out = Math.atan2(p.y * ky, p.x * kx);
				const tx = p.x + Math.cos(out) * (d.r + 30);
				const ty = p.y + Math.sin(out) * (d.r + 30);
				d.vx += (tx - d.x) * 0.02;
				d.vy += (ty - d.y) * 0.02 - d.y * 0.015 * (wide - 1);
			}
			// HCB and the categories stay put; branches get pushed off them and off each other.
			for (let i = 0; i < dirs.length; i++) {
				const a = dirs[i];
				for (let j = i + 1; j < dirs.length; j++) {
					const b = dirs[j];
					if (a.depth <= 1 && b.depth <= 1) continue;
					const dx = a.x - b.x;
					const dy = a.y - b.y;
					const d2 = dx * dx + dy * dy || 1;
					const min = a.r + b.r + 14;
					if (d2 > min * min * 4) continue;
					const dist = Math.sqrt(d2);
					const f = dist < min ? (min - dist) * 0.5 : ((min * min) / d2) * 0.3;
					// Category spokes don't move from pushing; their countries move twice as much instead.
					const wa = a.depth <= 1 ? 0 : b.depth <= 1 ? 2 : 1;
					const wb = b.depth <= 1 ? 0 : a.depth <= 1 ? 2 : 1;
					a.vx += (dx / dist) * f * wa;
					a.vy += (dy / dist) * f * wa;
					b.vx -= (dx / dist) * f * wb;
					b.vy -= (dy / dist) * f * wb;
				}
			}
			for (const d of dirs) {
				if (d.depth !== 2) continue;
				d.vx *= 0.75;
				d.vy *= 0.75;
				d.x += Math.max(-25, Math.min(25, d.vx));
				d.y += Math.max(-25, Math.min(25, d.vy));
			}
			// Then a hard rule: no two clusters overlap, whatever pulls on them. Moved apart by however much they
			// overlap, all of it on the one that can move.
			for (let pass = 0; pass < 2; pass++) {
				byX.sort((a, b) => a.x - b.x);
				for (let i = 0; i < byX.length; i++) {
					const a = byX[i];
					// Some slack, since clusters move while this pass runs.
					const reach = a.r + maxR + 10 + 25;
					for (let j = i + 1; j < byX.length; j++) {
						const b = byX[j];
						if (b.x - a.x > reach) break;
						const fa = a.depth <= 1;
						const fb = b.depth <= 1;
						if (fa && fb) continue;
						const dx = a.x - b.x;
						const dy = a.y - b.y;
						const min = a.r + b.r + 10;
						if (Math.abs(dx) > min || Math.abs(dy) > min) continue;
						const dist = Math.hypot(dx, dy) || 0.01;
						if (dist >= min) continue;
						const push = min - dist;
						const ux = dx / dist;
						const uy = dy / dist;
						const sa = fa ? 0 : fb ? 1 : 0.5;
						const sb = fb ? 0 : fa ? 1 : 0.5;
						a.x += ux * push * sa;
						a.y += uy * push * sa;
						b.x -= ux * push * sb;
						b.y -= uy * push * sb;
					}
				}
			}
		}
		let moved = 0;
		dirs.forEach((d, i) => (moved = Math.max(moved, Math.abs(d.x - px[i]), Math.abs(d.y - py[i]))));
		return moved;
	}

	// Redrawing is the expensive part, so it only happens when something changed. `layout` counts changes to
	// where orgs sit; `calm` counts frames the tree has been still, and past a few the physics rests too.
	// A big tree can wobble back and forth between the pulls and the no-overlap rule for good, so `settle`
	// counts frames since an org last joined, and past SETTLE_FRAMES the physics rests anyway.
	let layout = 0;
	let calm = 0;
	let settle = 0;
	const SETTLE_FRAMES = 150;
	const settling = () => calm < 30 && settle < SETTLE_FRAMES;
	let quietDrawn = false;

	// People on screen, by index.
	interface Person {
		x: number;
		y: number;
		org: number;
		last: number;
		score: number;
		seen: number;
		angle: number;
		/** Where it hovers next to its org, from the angle. */
		ax: number;
		ay: number;
		alpha: number;
	}
	let people = new Map<number, Person>();
	let beams: { p: number; o: number; life: number }[] = [];
	let sparks: { a: number; b: number; t: number; size: number }[] = [];
	const photos = new Map<number, HTMLImageElement>();
	let starring: number[] = [];

	function spend(p: number, o: number, day: number, animate: boolean) {
		place(o);
		const [ox, oy] = orgPos(o);
		let who = people.get(p);
		if (!who) {
			const a = Math.random() * Math.PI * 2;
			const angle = (p * 2.399) % (Math.PI * 2);
			who = { x: ox + Math.cos(a) * 80, y: oy + Math.sin(a) * 80, org: o, last: day, score: 0, seen: day, angle, ax: Math.cos(angle) * 12, ay: Math.sin(angle) * 12, alpha: 0 };
			people.set(p, who);
		}
		who.score = who.score * Math.exp(-(day - who.seen) / 14) + 1;
		who.seen = day;
		who.org = o;
		who.last = day;
		if (!animate) {
			who.x = ox + Math.cos(who.angle) * 12;
			who.y = oy + Math.sin(who.angle) * 12;
			who.alpha = 1;
			return;
		}
		orgHeat[o] = 1;
		beams.push({ p, o, life: 1 });
	}

	// Playback state.
	let day = $state(0);
	let playing = $state(false);
	let speed = $state(2);
	let shownOrgs = $state(0);
	let shownPeople = $state(0);
	let evAt = 0;
	let trAt = 0;
	let szAt = 0;
	// Orgs appear the first day money moves there, in that order.
	const born = untrack(() => data.orgs.born ?? []);
	const bornOrder = born.map((_, o) => o).sort((a, b) => born[a] - born[b]);
	const bornDays = bornOrder.map((o) => born[o]);
	let bornAt = 0;

	// Auto speed: the sleepiest stretches fly by at 32×, the busiest bursts slow to 1×, with a step for every
	// doubling in between. Busy means the next 30 days hold more activity than most of the replay's 30-day
	// spans. A new org counts as much as 25 people spending, since the tree jumping around is the jarring part,
	// and each transfer between orgs counts once.
	let auto = $state(true);
	const AHEAD = 30;
	const busyness = (() => {
		const perDay = new Float32Array(lastDay + AHEAD + 2);
		for (const d of ev.d) perDay[d]++;
		for (const d of bornDays) if (d <= lastDay) perDay[d] += 25;
		for (const d of tr.d) perDay[d]++;
		const sum = new Float64Array(perDay.length + 1);
		for (let i = 0; i < perDay.length; i++) sum[i + 1] = sum[i] + perDay[i];
		// The last month has fewer than 30 days ahead, so it counts the 30 days up to the end instead.
		return Array.from({ length: lastDay + 1 }, (_, d) => {
			const from = Math.max(0, Math.min(d, lastDay + 1 - AHEAD));
			return sum[from + AHEAD] - sum[from];
		});
	})();
	const ranked = busyness.filter((n) => n > 0).sort((a, b) => a - b);
	// How busy a span has to be for each step, slowest first: busier than 95% of spans gets 1×, and so on.
	const steps = [0.95, 0.85, 0.65, 0.45, 0.2].map((q) => ranked[Math.floor(ranked.length * q)] ?? Infinity);
	const autoSpeed = (d: number) => {
		const n = busyness[Math.max(0, Math.min(lastDay, Math.floor(d)))];
		const i = steps.findIndex((at) => n >= at);
		return i < 0 ? SPEEDS.length - 1 : i;
	};
	/** The fastest speed whose next `secs` seconds of playback, starting on day `d`, stay calm enough for it. */
	function fits(d: number, secs: number) {
		for (let c = SPEEDS.length - 1; c > 0; c--) {
			let ok = true;
			for (let k = 0; k <= 12 && ok; k++) ok = autoSpeed(d + (SPEEDS[c].days * secs * k) / 12) >= c;
			if (ok) return c;
		}
		return 0;
	}
	// A new speed has to hold for a moment before it's used, so a short burst doesn't make it flicker.
	let wanted = 1;
	let wantedFor = 0;
	// The speed it just changed to, shown in the corner for a couple of seconds.
	let speedNote = $state<{ label: string; key: number } | null>(null);
	let noteAge = 0;
	function showSpeed() {
		speedNote = { label: SPEEDS[speed].label, key: (speedNote?.key ?? 0) + 1 };
		noteAge = 0;
	}
	function setSpeed(i: number, note: boolean) {
		if (i === speed) return;
		speed = i;
		if (note) showSpeed();
	}
	// Big moments: a name shows beside the orgs it's about for a few seconds, and HCB-wide news in the corner.
	const moments = untrack(() => data.moments ?? []);
	const news = untrack(() => data.news ?? []);
	const momentDays = moments.map((m) => m.d);
	const newsDays = news.map((n) => n.d);
	const SHOW_SECONDS = 7;
	let momentAt = 0;
	let newsAt = 0;
	let showing: { m: number; age: number }[] = [];
	let headlines = $state<{ text: string; key: number; age: number }[]>([]);

	const firstAfter = (list: number[], d: number) => {
		let lo = 0;
		let hi = list.length;
		while (lo < hi) {
			const m = (lo + hi) >> 1;
			if (list[m] <= d) lo = m + 1;
			else hi = m;
		}
		return lo;
	};

	/** Jumps to a day: everything up to it placed, people active in the last few weeks standing at their org. */
	function seek(to: number) {
		day = Math.max(0, Math.min(lastDay, to));
		if (auto) {
			wanted = fits(day, 0.5);
			wantedFor = 0;
			setSpeed(wanted, false);
		}
		resetTree();
		people = new Map();
		beams = [];
		sparks = [];
		evAt = firstAfter(ev.d, day);
		trAt = firstAfter(tr.d, day);
		szAt = firstAfter(sz.d, day);
		for (let i = 0; i < szAt; i++) orgLevel[sz.o[i]] = sz.l[i];
		momentAt = firstAfter(momentDays, day);
		newsAt = firstAfter(newsDays, day);
		showing = [];
		headlines = [];
		bornAt = firstAfter(bornDays, day);
		for (let i = 0; i < bornAt; i++) place(bornOrder[i]);
		for (let i = 0; i < evAt; i++) place(ev.o[i]);
		for (let i = 0; i < trAt; i++) {
			place(tr.a[i]);
			place(tr.b[i]);
		}
		simulate(500);
		for (let i = firstAfter(ev.d, day - IDLE_DAYS); i < evAt; i++) spend(ev.p[i], ev.o[i], ev.d[i], false);
		snapCamera = true;
	}

	function advance(to: number) {
		while (evAt < ev.d.length && ev.d[evAt] <= to) {
			spend(ev.p[evAt], ev.o[evAt], ev.d[evAt], true);
			evAt++;
		}
		while (trAt < tr.d.length && tr.d[trAt] <= to) {
			place(tr.a[trAt]);
			place(tr.b[trAt]);
			orgHeat[tr.a[trAt]] = 1;
			sparks.push({ a: tr.a[trAt], b: tr.b[trAt], t: 0, size: 1.5 + Math.min(3, Math.log10(Math.max(10, tr.c[trAt])) - 1) });
			trAt++;
		}
		if (beams.length > 1500) beams.splice(0, beams.length - 1500);
		if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
		if (szAt < sz.d.length && sz.d[szAt] <= to) {
			const grew = new Set<Dir>();
			while (szAt < sz.d.length && sz.d[szAt] <= to) {
				orgLevel[sz.o[szAt]] = sz.l[szAt];
				const dir = orgDir[sz.o[szAt]];
				if (dir) grew.add(dir);
				szAt++;
			}
			for (const dir of grew) respace(dir);
			settle = 0;
			layout++;
		}
		while (bornAt < bornOrder.length && bornDays[bornAt] <= to) {
			place(bornOrder[bornAt]);
			orgHeat[bornOrder[bornAt]] = 0.7;
			bornAt++;
		}
		while (momentAt < moments.length && moments[momentAt].d <= to) {
			showing = [...showing, { m: momentAt, age: 0 }];
			for (const o of moments[momentAt].orgs) if (orgDir[o]) orgHeat[o] = 1;
			momentAt++;
		}
		while (newsAt < news.length && news[newsAt].d <= to) {
			headlines = [{ text: news[newsAt].text, key: newsAt, age: 0 }, ...headlines].slice(0, 3);
			newsAt++;
		}
	}

	// Camera: follows the whole tree, easing so growth feels smooth.
	let cam = { x: 0, y: 0, scale: 1 };
	let snapCamera = true;
	let canvas: HTMLCanvasElement;
	let stage: HTMLElement;
	let width = $state(0);
	let height = $state(0);
	let big = $state(false);

	function pickStars() {
		starring = [...people.entries()]
			.filter(([, w]) => w.alpha > 0.5)
			.sort((a, b) => b[1].score - a[1].score)
			.slice(0, PHOTOS)
			.map(([p]) => p);
		for (const p of starring) {
			const src = data.people.photo[p];
			if (src && !photos.has(p)) {
				const im = new Image();
				im.decoding = 'async';
				im.onload = () => (quietDrawn = false);
				im.src = img(src);
				photos.set(p, im);
			}
		}
	}

	function frame(dt: number) {
		if (playing && auto) {
			// Slowing down looks half a second ahead and happens right away, so it eases off just before a burst. Speeding up needs
			// a second and a half of calm ahead and has to hold for a moment, so it doesn't bounce back and forth.
			const slow = fits(day, 0.5);
			const fast = fits(day, 1.5);
			const want = slow < speed ? slow : fast > speed ? fast : speed;
			wantedFor = want === wanted ? wantedFor + dt : 0;
			wanted = want;
			if (want < speed || (want > speed && wantedFor > 1.2)) setSpeed(want, true);
		}
		if (speedNote) {
			noteAge += dt;
			if (noteAge > 2.5) speedNote = null;
		}
		if (playing) {
			const next = Math.min(lastDay, day + SPEEDS[speed].days * dt);
			advance(next);
			day = next;
			if (day >= lastDay) playing = false;
		}
		if (settling()) {
			settle++;
			// The pulls and the no-overlap rule leave a jiggle well under a pixel that never quite stops, so
			// anything below a sixth of a pixel counts as still.
			if (simulate(3) * cam.scale > 0.15) {
				calm = 0;
				layout++;
			} else calm++;
		}
		if (showing.length) {
			for (const sh of showing) sh.age += dt;
			showing = showing.filter((sh) => sh.age <= SHOW_SECONDS);
		}
		if (headlines.length) {
			for (const h of headlines) h.age += dt;
			if (headlines.some((h) => h.age > SHOW_SECONDS + 2)) headlines = headlines.filter((h) => h.age <= SHOW_SECONDS + 2);
		}

		// Fade and move people, drop the ones gone quiet.
		const ease = 1 - Math.exp(-dt * 3);
		let stirring = false;
		const today = day;
		for (const [p, w] of people) {
			const quiet = today - w.last > IDLE_DAYS;
			w.alpha = Math.max(0, Math.min(1, w.alpha + (quiet ? -dt * 1.5 : dt * 3)));
			if (quiet && w.alpha === 0) {
				people.delete(p);
				continue;
			}
			const dir = orgDir[w.org]!;
			const dx = (dir.x + orgDx[w.org] + w.ax - w.x) * ease;
			const dy = (dir.y + orgDy[w.org] + w.ay - w.y) * ease;
			w.x += dx;
			w.y += dy;
			if (Math.abs(dx) + Math.abs(dy) > 0.01 || (w.alpha > 0 && w.alpha < 1)) stirring = true;
		}
		const cool = Math.exp(-dt * 2);
		let glowing = false;
		for (let i = 0; i < orgHeat.length; i++)
			if (orgHeat[i] > 0.01) {
				orgHeat[i] *= cool;
				glowing = true;
			} else orgHeat[i] = 0;
		for (const b of beams) b.life -= dt * 2;
		beams = beams.filter((b) => b.life > 0);
		for (const s of sparks) s.t += dt * 1.2;
		sparks = sparks.filter((s) => s.t < 1);

		// Camera target: everything on screen, with room for labels.
		let x0 = Infinity;
		let y0 = Infinity;
		let x1 = -Infinity;
		let y1 = -Infinity;
		for (const d of dirs) {
			x0 = Math.min(x0, d.x - d.r);
			y0 = Math.min(y0, d.y - d.r);
			x1 = Math.max(x1, d.x + d.r);
			y1 = Math.max(y1, d.y + d.r);
		}
		const pad = 60;
		const scale = Math.min(3, (width - pad * 2) / Math.max(1, x1 - x0), (height - pad * 2) / Math.max(1, y1 - y0));
		const target = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale };
		const k = snapCamera ? 1 : 1 - Math.exp(-dt * 1.5);
		const next = { x: cam.x + (target.x - cam.x) * k, y: cam.y + (target.y - cam.y) * k, scale: cam.scale + (target.scale - cam.scale) * k };
		// Panning less than a twentieth of a pixel isn't worth a redraw.
		const panning = Math.abs(next.x - cam.x) * next.scale > 0.05 || Math.abs(next.y - cam.y) * next.scale > 0.05 || Math.abs(next.scale / cam.scale - 1) > 0.0002;
		if (panning || snapCamera) cam = next;
		snapCamera = false;

		// Nothing moving, glowing or flying: draw once and then rest until something changes.
		const resized = `${width}x${height}` !== drawnSize;
		drawnSize = `${width}x${height}`;
		const busy = resized || playing || panning || settling() || stirring || glowing || beams.length || sparks.length || showing.length || headlines.length;
		if (!busy && quietDrawn) return;
		quietDrawn = !busy;
		draw();
		shownOrgs = dirs.reduce((n, d) => n + d.files.length, 0);
		shownPeople = people.size;
	}

	let tree: HTMLCanvasElement | null = null;
	let treeKey = '';
	// The GPU draws the tree and everything moving when it can; the 2D canvas on top then only holds labels and
	// photos. Without WebGL2, or after the GPU drops it, the 2D canvas draws it all.
	let glCanvas: HTMLCanvasElement;
	let gl: ReplayGl | null | undefined;
	let glLayout = -1;
	const textWidths = new Map<string, number>();
	const glTreeLines = new Batch(LINE);
	const glTreeDots = new Batch(DOT);
	const glBeams = new Batch(LINE);
	const glDots = new Batch(DOT);
	const glSprites = new Batch(SPRITE);
	let treeAt = 0;
	let treeCam = { x: 0, y: 0, scale: 1 };
	let drawnSize = '';

	function drawTree(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number, dot: number) {
		c.fillStyle = STAGE;
		c.fillRect(0, 0, width, height);
		// Branches.
		c.lineWidth = 1;
		c.strokeStyle = 'rgba(255,255,255,0.14)';
		c.beginPath();
		for (const d of dirs) {
			if (!d.parent) continue;
			c.moveTo(sx(d.parent.x), sy(d.parent.y));
			c.lineTo(sx(d.x), sy(d.y));
		}
		c.stroke();

		// Where branches meet: HCB, each category, and faintly each country, so every line ends on something.
		for (const d of dirs) {
			const r = d.depth === 0 ? 4 : d.depth === 1 ? 3.5 : 1.5;
			c.globalAlpha = d.depth === 2 ? 0.5 : 1;
			c.fillStyle = d.depth === 0 ? '#ffffff' : d.color;
			c.beginPath();
			c.arc(sx(d.x), sy(d.y), r, 0, Math.PI * 2);
			c.fill();
		}
		c.globalAlpha = 1;

		// Orgs, one path per color. Up to a couple of pixels a square looks just like a circle and is far
		// cheaper to draw.
		const byColor = new Map<string, number[]>();
		for (const d of dirs) if (d.files.length) byColor.set(d.color, [...(byColor.get(d.color) ?? []), ...d.files]);
		for (const [color, orgs] of byColor) {
			c.fillStyle = color;
			c.beginPath();
			for (const o of orgs) {
				const [x, y] = orgPos(o);
				const r = dot * orgScale(o);
				if (r > 2.2) {
					c.moveTo(sx(x) + r, sy(y));
					c.arc(sx(x), sy(y), r, 0, Math.PI * 2);
				} else c.rect(sx(x) - r, sy(y) - r, r * 2, r * 2);
			}
			c.fill();
		}

	}

	function draw() {
		const ctx = canvas.getContext('2d');
		if (!ctx || !width || !height) return;
		// Dots a couple of pixels wide don't gain from a full retina canvas, and pixels are most of the cost.
		const dpr = Math.min(1.5, window.devicePixelRatio || 1);
		if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
		}
		const sx = (x: number) => (x - cam.x) * cam.scale + width / 2;
		const sy = (y: number) => (y - cam.y) * cam.scale + height / 2;
		const dot = Math.max(1.2, ORG_R * cam.scale);

		// The tree itself (branches and thousands of org dots) only changes when the layout or camera does, so it's
		// drawn onto its own canvas and copied in; everything that moves goes on top.
		if (gl === undefined)
			gl = ReplayGl.create(glCanvas, STAGE, () => {
				gl = null;
				treeKey = '';
				quietDrawn = false;
			});
		if (gl) {
			// Labels and photos go to the GPU too, so the 2D canvas stays blank and is only used to measure text.
			drawGl(gl, dpr, dot);
			glSprites.reset();
			drawOverlay(ctx, sx, sy, gl, dpr);
			gl.render({ x: cam.x, y: cam.y, scale: cam.scale, width, height, dpr, dot }, glBeams, glDots, glSprites);
		} else {
			drawMoving(ctx, sx, sy, dot, dpr);
			drawOverlay(ctx, sx, sy);
		}
	}

	/** Hands the tree (when it changed) to the GPU and fills this frame's moving bits. */
	function drawGl(g: ReplayGl, dpr: number, dot: number) {
		if (glLayout !== layout) {
			glLayout = layout;
			glTreeLines.reset();
			glTreeDots.reset();
			const branch = rgb('#ffffff');
			for (const d of dirs) if (d.parent) glLine(glTreeLines, d.parent.x, d.parent.y, d.x, d.y, branch, 0.14);
			for (const d of dirs) glDot(glTreeDots, d.x, d.y, d.depth === 0 ? 4 : d.depth === 1 ? 3.5 : 1.5, rgb(d.depth === 0 ? '#ffffff' : d.color), d.depth === 2 ? 0.5 : 1);
			for (const d of dirs) {
				const c = rgb(d.color);
				for (const o of d.files) {
					const [x, y] = orgPos(o);
					glDot(glTreeDots, x, y, -orgScale(o), c, 1);
				}
			}
			g.setTree(glTreeLines, glTreeDots);
		}
		glBeams.reset();
		for (const b of beams) {
			const w = people.get(b.p);
			if (!w || !orgDir[b.o]) continue;
			const [ox, oy] = orgPos(b.o);
			glLine(glBeams, w.x, w.y, ox, oy, rgb(orgDir[b.o]!.color), Math.max(0, b.life) * 0.55 * w.alpha);
		}
		glDots.reset();
		const white = rgb('#ffffff');
		for (let o = 0; o < orgHeat.length; o++) {
			const h = orgHeat[o];
			if (h < 0.05 || !orgDir[o]) continue;
			const [x, y] = orgPos(o);
			glDot(glDots, x, y, dot + 2.5 * h, white, h);
		}
		const lilac = rgb('#D7BAFF');
		for (const s of sparks) {
			if (!orgDir[s.a] || !orgDir[s.b]) continue;
			const [ax, ay] = orgPos(s.a);
			const [bx, by] = orgPos(s.b);
			const e = s.t * s.t * (3 - 2 * s.t);
			glDot(glDots, ax + (bx - ax) * e, ay + (by - ay) * e, s.size, lilac, Math.sin(s.t * Math.PI));
		}
		const stars = new Set(starring);
		const pale = rgb('#ece6f5');
		for (const [p, w] of people) {
			if (stars.has(p) && photos.get(p)?.complete && photos.get(p)!.naturalWidth) continue;
			glDot(glDots, w.x, w.y, 2.2, pale, w.alpha * 0.85);
		}
	}

	/** The 2D way: the cached tree, then beams, glows, sparks and people over it. */
	function drawMoving(ctx: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number, dot: number, dpr: number) {
		const key = `${layout}|${cam.x}|${cam.y}|${cam.scale}|${canvas.width}|${canvas.height}`;
		tree ??= document.createElement('canvas');
		// While playing a big tree that's barely drifting, 15 redraws a second look the same as 30. Early on, or
		// whenever the camera really moves, every frame gets one so nothing steps.
		const now = performance.now();
		const sized = tree.width === canvas.width && tree.height === canvas.height;
		const drift = Math.max(Math.abs(cam.x - treeCam.x) * cam.scale, Math.abs(cam.y - treeCam.y) * cam.scale, Math.abs(cam.scale / treeCam.scale - 1) * width);
		const cheap = !playing || !sized || shownOrgs < 1500 || drift > 0.5 || now - treeAt > 66;
		if (key !== treeKey && cheap) {
			treeKey = key;
			treeAt = now;
			treeCam = { ...cam };
			if (tree.width !== canvas.width || tree.height !== canvas.height) {
				tree.width = canvas.width;
				tree.height = canvas.height;
			}
			const tctx = tree.getContext('2d')!;
			tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			drawTree(tctx, sx, sy, dot);
		}
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.drawImage(tree, 0, 0);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

		// Beams from people to where they spent.
		ctx.lineWidth = 1;
		for (const b of beams) {
			const w = people.get(b.p);
			if (!w || !orgDir[b.o]) continue;
			const [ox, oy] = orgPos(b.o);
			ctx.globalAlpha = Math.max(0, b.life) * 0.55 * w.alpha;
			ctx.strokeStyle = orgDir[b.o]!.color;
			ctx.beginPath();
			ctx.moveTo(sx(w.x), sy(w.y));
			ctx.lineTo(sx(ox), sy(oy));
			ctx.stroke();
		}
		ctx.globalAlpha = 1;

		// Orgs that just saw money glow.
		for (let o = 0; o < orgHeat.length; o++) {
			const h = orgHeat[o];
			if (h < 0.05 || !orgDir[o]) continue;
			const [x, y] = orgPos(o);
			ctx.globalAlpha = h;
			ctx.fillStyle = '#ffffff';
			ctx.beginPath();
			ctx.arc(sx(x), sy(y), dot + 2.5 * h, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = 1;

		// Money moved between orgs.
		ctx.fillStyle = '#D7BAFF';
		for (const s of sparks) {
			if (!orgDir[s.a] || !orgDir[s.b]) continue;
			const [ax, ay] = orgPos(s.a);
			const [bx, by] = orgPos(s.b);
			const e = s.t * s.t * (3 - 2 * s.t);
			ctx.globalAlpha = Math.sin(s.t * Math.PI);
			ctx.beginPath();
			ctx.arc(sx(ax + (bx - ax) * e), sy(ay + (by - ay) * e), s.size, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = 1;

		// People: dots, then photos for the busiest.
		const stars = new Set(starring);
		ctx.fillStyle = '#ece6f5';
		for (const [p, w] of people) {
			if (stars.has(p) && photos.get(p)?.complete && photos.get(p)!.naturalWidth) continue;
			ctx.globalAlpha = w.alpha * 0.85;
			ctx.beginPath();
			ctx.arc(sx(w.x), sy(w.y), 2.2, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = 1;
	}

	/** Photos of the busiest people, then labels. With the GPU they become pictures painted once and reused. */
	function drawOverlay(ctx: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number, g?: ReplayGl, dpr = 1) {
		const size = 18;
		const photo = (c: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number) => {
			c.save();
			c.beginPath();
			c.arc(x, y, size / 2, 0, Math.PI * 2);
			c.clip();
			c.drawImage(im, x - size / 2, y - size / 2, size, size);
			c.restore();
			c.strokeStyle = '#D7BAFF';
			c.lineWidth = 1.5;
			c.beginPath();
			c.arc(x, y, size / 2, 0, Math.PI * 2);
			c.stroke();
		};
		for (const p of starring) {
			const w = people.get(p);
			const im = photos.get(p);
			if (!w || !im?.complete || !im.naturalWidth) continue;
			const x = sx(w.x);
			const y = sy(w.y);
			if (g) {
				const box = size + 2;
				g.sprite(glSprites, `p${p}`, box, box, x - box / 2, y - box / 2, w.alpha, dpr, (c) => photo(c, im, box / 2, box / 2));
				continue;
			}
			ctx.globalAlpha = w.alpha;
			photo(ctx, im, x, y);
		}
		ctx.globalAlpha = 1;

		// Labels: categories always, countries once they're big enough, the busiest people's names.
		ctx.textBaseline = 'middle';
		ctx.lineWidth = 3;
		ctx.strokeStyle = STAGE;
		// Reading or setting ctx.font makes the browser parse or print the whole font, so it's only set when it
		// changes and the current one is kept here.
		let cur = '';
		const useFont = (f: string) => {
			if (f === cur) return;
			cur = f;
			ctx.font = f;
		};
		const measure = (text: string) => {
			const key = `${cur}|${text}`;
			let w = textWidths.get(key);
			if (w === undefined) {
				w = ctx.measureText(text).width;
				textWidths.set(key, w);
			}
			return w;
		};
		const label = (text: string, x: number, y: number, font: string, color: string) => {
			if (g) {
				useFont(font);
				// The outline reaches 1.5px past the letters; the box leaves room for it and for descenders.
				const w = measure(text) + 6;
				const h = Number(/(\d+)px/.exec(font)?.[1] ?? 12) + 8;
				const left = ctx.textAlign === 'center' ? x - w / 2 : x - 3;
				g.sprite(glSprites, `${font}|${color}|${text}`, w, h, left, y - h / 2, ctx.globalAlpha, dpr, (c) => {
					c.font = font;
					c.textBaseline = 'middle';
					c.lineWidth = 3;
					c.strokeStyle = STAGE;
					c.strokeText(text, 3, h / 2);
					c.fillStyle = color;
					c.fillText(text, 3, h / 2);
				});
				return;
			}
			useFont(font);
			ctx.strokeText(text, x, y);
			ctx.fillStyle = color;
			ctx.fillText(text, x, y);
		};
		// Each label claims a box; a later one that would overlap is skipped.
		const taken: [number, number, number, number][] = [];
		const free = (x: number, y: number, w: number, h: number) => {
			if (taken.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + h > b)) return false;
			taken.push([x, y, x + w, y + h]);
			return true;
		};
		// Moments first, beside the middle of the orgs they're about, so nothing else takes their spot.
		ctx.textAlign = 'center';
		const momentBoxes: number[][] = [];
		for (const sh of showing) {
			const all = moments[sh.m].orgs.filter((o) => orgDir[o]);
			if (!all.length) continue;
			// Beside the branch holding most of them: a round split over two clusters would land in between.
			const per = new Map<Dir, number>();
			for (const o of all) per.set(orgDir[o]!, (per.get(orgDir[o]!) ?? 0) + 1);
			const home = [...per].sort((a, b) => b[1] - a[1])[0][0];
			const placed = all.filter((o) => orgDir[o] === home);
			// Above the bulk of them: the middle by median, so a few strays don't drag it, and the edge
			// most of them sit inside.
			const pts = placed.map(orgPos);
			const mid = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
			const cx = mid(pts.map((p) => p[0]));
			const cy = mid(pts.map((p) => p[1]));
			const dist = pts.map(([px, py]) => Math.hypot(px - cx, py - cy)).sort((a, b) => a - b);
			const reach = dist[Math.floor((dist.length - 1) * 0.8)] * cam.scale;
			let x = sx(cx);
			let y = sy(cy) - reach - 12;
			useFont('700 15px system-ui, sans-serif');
			const w = measure(moments[sh.m].text);
			// Kept on the stage: below the cluster when there's no room above.
			if (y < 18) y = sy(cy) + reach + 20;
			y = Math.max(18, Math.min(height - 12, y));
			x = Math.max(w / 2 + 8, Math.min(width - w / 2 - 8, x));
			// Moments at once (Argosy and FTCSIM) never overlap: the nearest free spot above or below, or not
			// at all this frame.
			const hits = (yy: number) => momentBoxes.some((b) => b[0] < x + w / 2 + 6 && b[2] > x - w / 2 - 6 && b[1] < yy + 11 && b[3] > yy - 11);
			const spot = [0, -22, 22, -44, 44, -66, 66, -88, 88].map((dy) => y + dy).find((yy) => yy > 14 && yy < height - 10 && !hits(yy));
			if (spot === undefined) continue;
			y = spot;
			momentBoxes.push([x - w / 2, y - 9, x + w / 2, y + 9]);
			// Always shown, even over another label: it's what's happening right now.
			taken.push([x - w / 2, y - 9, x + w / 2, y + 9]);
			ctx.globalAlpha = Math.min(1, sh.age * 3, (SHOW_SECONDS - sh.age) / 1.5);
			label(moments[sh.m].text, x, y, cur, '#D7BAFF');
		}
		ctx.globalAlpha = 1;
		label('HCB', sx(0), sy(0) - 14, '700 14px system-ui, sans-serif', '#ffffff');
		for (const d of dirs) {
			if (d.depth !== 1) continue;
			// Right above its own junction dot.
			const x = sx(d.x);
			const y = sy(d.y) - 13;
			useFont('600 13px system-ui, sans-serif');
			const w = measure(d.label);
			if (free(x - w / 2, y - 8, w, 16)) label(d.label, x, y, cur, '#ffffff');
		}
		// Bigger clusters pick their spot first. A big cluster's name sits in its middle, where it can't be
		// mistaken for a neighbor's; a small one's goes under it, or above it, and is skipped when both are taken.
		for (const d of [...dirs].sort((a, b) => b.files.length - a.files.length)) {
			const program = data.countries[data.orgs.country[d.files[0]]]?.startsWith('@');
			// "Other" only says something next to named siblings.
			if (d.label === 'Other' && !dirs.some((e) => e.parent === d.parent && e !== d && e.files.length)) continue;
			if (d.depth !== 2 || d.files.length < (program ? 8 : 25) || d.r * cam.scale < (program ? 10 : 18)) continue;
			const x = sx(d.x);
			const r = d.r * cam.scale;
			useFont('11px system-ui, sans-serif');
			const big = r >= 30;
			if (big) useFont('600 12px system-ui, sans-serif');
			const wide = measure(d.label);
			const spot = (big ? [0, 16, -16] : [r + 8, -r - 8])
				.map((dy) => sy(d.y) + dy)
				.find((y) => y > 12 && y < height - 8 && free(x - wide / 2, y - 7, wide, 14));
			if (spot !== undefined) label(d.label, x, spot, cur, big ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.6)');
		}
		ctx.textAlign = 'left';
		let named = 0;
		for (const p of starring) {
			if (named >= NAMES) break;
			const w = people.get(p);
			if (!w || w.alpha < 0.5) continue;
			const x = sx(w.x) + 13;
			const y = sy(w.y);
			useFont('12px system-ui, sans-serif');
			const name = data.people.name[p];
			if (!free(x, y - 8, measure(name), 16)) continue;
			ctx.globalAlpha = w.alpha;
			label(name, x, y, cur, '#ece6f5');
			named++;
		}
		ctx.globalAlpha = 1;
	}

	onMount(() => {
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		seek(still ? lastDay : 0);
		playing = !still;
		if (playing) showSpeed();
		let raf = 0;
		let prev = performance.now();
		let due = prev;
		let stars = 0;
		const loop = (now: number) => {
			raf = requestAnimationFrame(loop);
			// 24 frames a second is plenty for drifting dots. Frames go by a schedule rather than the time since the
			// last one, so a 60Hz screen alternates gaps of two and three and still averages 24, not 20.
			if (now < due - 4) return;
			due = Math.max(due, now - 50) + 1000 / 24;
			const dt = Math.min(0.1, (now - prev) / 1000);
			prev = now;
			stars -= dt;
			if (stars <= 0) {
				pickStars();
				stars = 0.5;
			}
			frame(dt);
		};
		raf = requestAnimationFrame(loop);
		const onFull = () => (big = document.fullscreenElement === stage);
		document.addEventListener('fullscreenchange', onFull);
		return () => {
			cancelAnimationFrame(raf);
			document.removeEventListener('fullscreenchange', onFull);
		};
	});

	function toggle() {
		if (!playing && day >= lastDay) seek(0);
		playing = !playing;
		if (playing) showSpeed();
	}
	/** Jumps to a little before a moment, so it plays and its caption shows. */
	function jump(to: number) {
		seek(to - 10);
		pickStars();
		playing = true;
		showSpeed();
	}
	function scrub(e: Event) {
		seek(Number((e.currentTarget as HTMLInputElement).value));
		pickStars();
	}
	function fullscreen() {
		if (document.fullscreenElement) void document.exitFullscreen();
		else void stage.requestFullscreen?.();
	}
</script>

<div class="stage" class:big bind:this={stage}>
	<div class="screen" bind:clientWidth={width} bind:clientHeight={height}>
		<div role="img" aria-label="Replay of HCB organizations and the people spending at them">
			<canvas class="gl" bind:this={glCanvas} style:width="{width}px" style:height="{height}px"></canvas>
			<canvas bind:this={canvas} style:width="{width}px" style:height="{height}px"></canvas>
		</div>
		<div class="hud" aria-live="off">
			<strong>{fmtDate.format(dateOf(day))}</strong>
			<span>{count(shownOrgs)} organizations · {count(shownPeople)} people spending</span>
		</div>
		{#if speedNote}
			{#key speedNote.key}<p class="speed-note">{speedNote.label}</p>{/key}
		{/if}
		<ol class="news" aria-live="polite">
			{#each headlines as h (h.key)}
				<li style:opacity={Math.min(1, (SHOW_SECONDS + 2 - h.age) / 1.5)}>{h.text}</li>
			{/each}
		</ol>
	</div>
	<div class="controls">
		<button type="button" class="tool" onclick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
			{#if playing}<Pause size={15} aria-hidden="true" />{:else}<Play size={15} aria-hidden="true" />{/if}
		</button>
		<div class="track">
			<input type="range" min="0" max={lastDay} step="1" value={Math.floor(day)} oninput={scrub} aria-label="Day" />
			{#each [...news.map((n) => ({ ...n, all: true })), ...moments.map((m) => ({ ...m, all: false }))] as m, i (i)}
				<button
					type="button"
					class="mark"
					class:all={m.all}
					style:left="calc(8px + (100% - 16px) * {m.d / Math.max(1, lastDay)})"
					title={`${m.text} (${fmtDate.format(dateOf(m.d))})`}
					aria-label={`Jump to ${m.text}`}
					onclick={() => jump(m.d)}
				></button>
			{/each}
		</div>
		<div class="modes" role="group" aria-label="Speed">
			<button
				type="button"
				aria-pressed={auto}
				onclick={() => {
					auto = true;
					wanted = fits(day, 0.5);
					wantedFor = 0;
					setSpeed(wanted, true);
				}}>Auto</button
			>
			{#each MANUAL as i (i)}
				{@const s = SPEEDS[i]}
				<button
					type="button"
					aria-pressed={!auto && speed === i}
					onclick={() => {
						auto = false;
						setSpeed(i, false);
					}}>{s.label}</button
				>
			{/each}
		</div>
		<button type="button" class="tool" onclick={fullscreen}>
			{#if big}<Minimize2 size={15} aria-hidden="true" /> Exit full screen{:else}<Maximize2 size={15} aria-hidden="true" /> Full screen{/if}
		</button>
	</div>
	<ul class="legend">
		{#each spokes as ci (ci)}
			<li><i style:background={PALETTE[catSlot(ci)]}></i>{catName(ci)}</li>
		{/each}
		<li><i class="person"></i>A person spending</li>
		<li><i class="spark"></i>Money moved between orgs</li>
	</ul>
</div>

<style>
	.stage {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.screen {
		position: relative;
		height: min(70vh, 720px);
		min-height: 360px;
		border-radius: 8px;
		overflow: hidden;
		background: #161519;
	}
	.stage.big {
		background: var(--bg);
		padding: 1rem;
	}
	.stage.big .screen {
		flex: 1;
		height: auto;
	}
	canvas {
		display: block;
		position: relative;
	}
	canvas.gl {
		position: absolute;
		top: 0;
		left: 0;
	}
	.hud {
		position: absolute;
		top: 0.8rem;
		left: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		color: #ece6f5;
		font-variant-numeric: tabular-nums;
		pointer-events: none;
		text-shadow: 0 1px 3px #161519;
	}
	.hud strong {
		font-size: 1.25rem;
	}
	.hud span {
		font-size: var(--fs-sm);
		color: rgb(236 230 245 / 0.75);
	}
	/* Bottoms line up with the slider's, so the buttons sit level with the bar rather than below the ticks. */
	.controls {
		display: flex;
		align-items: flex-end;
		gap: 1rem;
	}
	/* Play and full screen match in height, whether or not they have text. */
	.controls .tool {
		height: 1.875rem;
	}
	.track {
		position: relative;
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
	}
	.track input {
		width: 100%;
		margin: 0;
		accent-color: var(--accent-ink);
	}
	/* A tick above the slider for each big moment; the button is wider than its line to be easy to hit. */
	.mark {
		position: absolute;
		top: -0.65rem;
		width: 0.75rem;
		height: 0.7rem;
		margin-left: -0.375rem;
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
	}
	.mark::before {
		content: '';
		position: absolute;
		inset: 0 calc(50% - 1px);
		background: var(--muted);
	}
	.mark:hover::before,
	.mark:focus-visible::before {
		background: var(--accent-ink);
	}
	/* Auto speed's latest pick, bottom right, gone after a couple of seconds. */
	.speed-note {
		position: absolute;
		right: 1rem;
		bottom: 0.8rem;
		margin: 0;
		font-size: 1rem;
		font-weight: 700;
		color: #ffffff;
		text-shadow: 0 1px 3px #161519;
		pointer-events: none;
		animation: note 2.5s ease-out forwards;
	}
	@keyframes note {
		0% {
			opacity: 0;
			transform: translateY(4px);
		}
		12%,
		70% {
			opacity: 1;
			transform: none;
		}
		100% {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.speed-note {
			animation: none;
		}
	}
	/* HCB-wide news: top right, newest first. */
	.news {
		position: absolute;
		top: 0.8rem;
		right: 1rem;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
		pointer-events: none;
	}
	.news li {
		font-size: 1rem;
		font-weight: 700;
		color: #ffffff;
		text-shadow: 0 1px 3px #161519;
	}
	.news li:first-child {
		animation: rise 0.4s ease-out;
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(-4px);
		}
	}
	/* News ticks stand a little taller than org moments. */
	.mark.all {
		top: -0.85rem;
		height: 0.9rem;
	}
	@media (prefers-reduced-motion: reduce) {
		.news li:first-child {
			animation: none;
		}
	}
	.tool {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font: inherit;
		font-size: 0.85rem;
		padding: 0.3rem 0.7rem;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
		white-space: nowrap;
	}
	.modes {
		display: flex;
		gap: 0.8rem;
	}
	.modes button {
		font: inherit;
		font-size: var(--fs-sm);
		padding: 0.15rem 0;
		border: 0;
		border-bottom: 2px solid transparent;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.modes button[aria-pressed='true'] {
		color: var(--text);
		font-weight: 600;
		border-bottom-color: var(--accent-ink);
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 1.1rem;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--muted);
		font-size: var(--fs-sm);
	}
	.legend li {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
	}
	.legend i {
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 50%;
		forced-color-adjust: none;
	}
	.legend i.person {
		background: #ece6f5;
		outline: 1px solid var(--border-strong);
	}
	.legend i.spark {
		background: #d7baff;
		outline: 1px solid var(--border-strong);
	}
	@media (max-width: 600px) {
		.controls {
			flex-wrap: wrap;
		}
		.track {
			flex-basis: 100%;
			order: 5;
		}
	}
</style>

// Days, weeks, months and years for the time charts, all in UTC. Weeks start on Monday, like Postgres's
// date_trunc('week'). A date is YYYY-MM-DD; a "day number" counts days since 1970-01-01.

export type Unit = 'day' | 'week' | 'month' | 'year';
export const UNITS: Unit[] = ['day', 'week', 'month', 'year'];

/** One day's (or one bucket's) numbers. `part` is what's drawn apart, `cents` the money behind `n`. */
export interface TimeRow {
	d: string;
	n: number;
	part?: number;
	cents?: number;
}

const DAY = 86_400_000;

export const dayNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
export const dateOf = (n: number) => new Date(Math.round(n) * DAY).toISOString().slice(0, 10);

/** The first day of the bucket a date falls in. */
export function bucketStart(d: string, unit: Unit): string {
	if (unit === 'day') return d;
	if (unit === 'month') return `${d.slice(0, 7)}-01`;
	if (unit === 'year') return `${d.slice(0, 4)}-01-01`;
	const n = dayNum(d);
	// 1970-01-01 was a Thursday, so Monday is 3 days before any n where (n + 3) % 7 == 0.
	return dateOf(n - ((((n + 3) % 7) + 7) % 7));
}

/** The first day of the bucket after the one starting on `start`. */
export function nextBucket(start: string, unit: Unit): string {
	if (unit === 'day') return dateOf(dayNum(start) + 1);
	if (unit === 'week') return dateOf(dayNum(start) + 7);
	const [y, m] = start.split('-').map(Number);
	if (unit === 'year') return `${y + 1}-01-01`;
	return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

/** How many buckets of a unit cover the days from `lo` to `hi` (day numbers, hi not included). */
export function bucketCount(lo: number, hi: number, unit: Unit): number {
	const span = Math.max(0, hi - lo);
	return Math.ceil(span / { day: 1, week: 7, month: 30.44, year: 365.25 }[unit]) + 1;
}

export interface Bucket {
	/** First day of the bucket. */
	d: string;
	/** Day numbers it covers, end not included. */
	from: number;
	to: number;
	n: number;
	part: number;
	cents: number;
}

/**
 * Buckets covering `lo` to `hi` (day numbers), with gaps as zero. Rows can be days, which are added up, or
 * already one per bucket of this unit (counts that can't be added up, like different people in a week).
 */
export function buckets(rows: readonly TimeRow[], unit: Unit, lo: number, hi: number): Bucket[] {
	const by = new Map<string, Bucket>();
	for (const r of rows) {
		const n = dayNum(r.d);
		if (n < lo - 400 || n > hi + 1) continue; // a year of slack, so the edge buckets get their whole sum
		const d = bucketStart(r.d, unit);
		const b = by.get(d) ?? { d, from: dayNum(d), to: dayNum(nextBucket(d, unit)), n: 0, part: 0, cents: 0 };
		b.n += r.n;
		b.part += r.part ?? 0;
		b.cents += r.cents ?? 0;
		by.set(d, b);
	}
	const out: Bucket[] = [];
	for (let d = bucketStart(dateOf(lo), unit); dayNum(d) < hi; d = nextBucket(d, unit)) {
		out.push(by.get(d) ?? { d, from: dayNum(d), to: dayNum(nextBucket(d, unit)), n: 0, part: 0, cents: 0 });
	}
	return out;
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' });
const dayFmt = fmt({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const shortDayFmt = fmt({ month: 'short', day: 'numeric', year: 'numeric' });
const monthFmt = fmt({ month: 'long', year: 'numeric' });

/** "Mon, Mar 3, 2025", "Week of Mar 3, 2025", "March 2025", "2025". */
export function bucketLabel(d: string, unit: Unit): string {
	const date = new Date(`${d}T00:00:00Z`);
	if (unit === 'day') return dayFmt.format(date);
	if (unit === 'week') return `Week of ${shortDayFmt.format(date)}`;
	if (unit === 'month') return monthFmt.format(date);
	return d.slice(0, 4);
}

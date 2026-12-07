// Money per calendar month (or per week, for short histories), for the charts on org and merchant pages.

export type Unit = 'month' | 'week';

/** Histories shorter than this many months are charted by week. */
export const WEEKLY_UNDER = 6;

export interface Month {
	/** YYYY-MM, or the week's Monday as YYYY-MM-DD. */
	month: string;
	inflow: number;
	outflow: number;
	/** Part of the inflow that came from monthly donations, when known. */
	recurring?: number;
	/** At the end of the month, when known. */
	balance?: number;
}

const nextMonth = (m: string) => {
	const [y, mo] = m.split('-').map(Number);
	return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

/** A YYYY-MM-DD day plus some days. */
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The Monday of the week a day falls in, like Postgres's date_trunc('week'). */
export function weekStart(day: string) {
	const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
	return addDays(day, -((dow + 6) % 7));
}

/** The search filter for one period: `on:` a month, or the seven days of a week. */
export const periodFilter = (period: string, unit: Unit) =>
	unit === 'week' ? `after:${period} before:${addDays(period, 6)}` : `on:${period}`;

/** The current period: this month, or this week's Monday. */
export const currentPeriod = (unit: Unit) => (unit === 'week' ? weekStart(new Date().toISOString().slice(0, 10)) : new Date().toISOString().slice(0, 7));

/** Every month (or week) from the first row's to `end`, with empty ones as zeros. */
export function fillMonths(
	rows: { month: string; inflow: number; outflow: number; recurring?: number }[],
	end: string,
	unit: Unit = 'month'
): Month[] {
	const next = unit === 'week' ? (d: string) => addDays(d, 7) : nextMonth;
	if (!rows.length) return [];
	const byMonth = new Map(rows.map((r) => [r.month, r]));
	const last = rows.reduce((a, r) => (r.month > a ? r.month : a), end);
	const out: Month[] = [];
	for (let m = rows.reduce((a, r) => (r.month < a ? r.month : a), rows[0].month); m <= last; m = next(m)) {
		const r = byMonth.get(m);
		out.push({ month: m, inflow: r?.inflow ?? 0, outflow: r?.outflow ?? 0, ...(rows[0].recurring !== undefined && { recurring: r?.recurring ?? 0 }) });
	}
	return out;
}

/** Works the balance backwards from today's, so the last month always matches it. */
export function withBalance(months: Month[], current: number): Month[] {
	let balance = current;
	const out = months.map((m) => ({ ...m }));
	for (let i = out.length - 1; i >= 0; i--) {
		out[i].balance = balance;
		balance -= out[i].inflow - out[i].outflow;
	}
	return out;
}

// Money per calendar month, for the charts on org and merchant pages.

export interface Month {
	/** YYYY-MM */
	month: string;
	inflow: number;
	outflow: number;
	/** Part of the inflow that came from monthly donations, when known. */
	recurring?: number;
	/** At the end of the month, when known. */
	balance?: number;
}

const next = (m: string) => {
	const [y, mo] = m.split('-').map(Number);
	return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

/** Every month from the first row's to `end`, with empty months as zeros. */
export function fillMonths(rows: { month: string; inflow: number; outflow: number; recurring?: number }[], end: string): Month[] {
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

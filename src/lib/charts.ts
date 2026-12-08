// Small helpers shared by the big charts.

const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });

/** Cents as short dollars for chart labels: $1.2M, $182K. */
export const shortMoney = (cents: number) => compact.format(cents / 100);

/** Canvas can't use CSS variables, and the tokens are light-dark() pairs, so a probe element resolves them to plain colors. */
export function readTokens<K extends string>(host: HTMLElement, tokens: Record<K, string>): Record<K, string> {
	const probe = document.createElement('i');
	host.append(probe);
	const out = {} as Record<K, string>;
	for (const [key, token] of Object.entries(tokens) as [K, string][]) {
		probe.style.color = `var(${token})`;
		out[key] = getComputedStyle(probe).color;
	}
	probe.remove();
	return out;
}

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/**
 * Squarified treemap (Bruls, Huizing and van Wijk): fills rows along the short side, and starts a new row
 * once adding a box would make the row's boxes less square. Items should come biggest first.
 */
export function squarify<T>(items: T[], value: (t: T) => number, box: Rect): (Rect & { item: T })[] {
	let { x, y, w, h } = box;
	const list = items.filter((i) => value(i) > 0);
	const sum = list.reduce((n, i) => n + value(i), 0);
	if (!list.length || sum <= 0 || w <= 0 || h <= 0) return [];
	const scale = (w * h) / sum;
	const out: (Rect & { item: T })[] = [];
	const worst = (row: T[], side: number) => {
		const areas = row.map((i) => value(i) * scale);
		const s = areas.reduce((a, b) => a + b, 0);
		return Math.max(...areas.map((a) => Math.max((side * side * a) / (s * s), (s * s) / (side * side * a))));
	};
	let row: T[] = [];
	let at = 0;
	while (at < list.length || row.length) {
		const side = Math.min(w, h);
		if (at < list.length && (!row.length || worst([...row, list[at]], side) <= worst(row, side))) {
			row.push(list[at++]);
			if (at < list.length) continue;
		}
		const area = row.reduce((n, i) => n + value(i) * scale, 0);
		const thick = area / side;
		let along = 0;
		for (const i of row) {
			const len = (value(i) * scale) / thick;
			out.push(w >= h ? { item: i, x, y: y + along, w: thick, h: len } : { item: i, x: x + along, y, w: len, h: thick });
			along += len;
		}
		if (w >= h) {
			x += thick;
			w -= thick;
		} else {
			y += thick;
			h -= thick;
		}
		row = [];
	}
	return out;
}

/**
 * Where a tooltip goes, as inline style: beside the pointer, flipped to the left or above it past the middle
 * of its box, so it never sticks out and makes the box scroll.
 */
export function tipAt(x: number, y: number, box: { width: number; height: number }) {
	const across = x > box.width / 2 ? `right: ${box.width - x + 12}px` : `left: ${x + 12}px`;
	const down = y > box.height / 2 ? `bottom: ${box.height - y + 12}px` : `top: ${y + 12}px`;
	return `${across}; ${down}`;
}

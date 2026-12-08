// Small helpers shared by the big charts.

const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });

/** Cents as short dollars for chart labels: $1.2M, $182K. */
export const shortMoney = (cents: number) => compact.format(cents / 100);

/**
 * Where a tooltip goes, as inline style: beside the pointer, flipped to the left or above it past the middle
 * of its box, so it never sticks out and makes the box scroll.
 */
export function tipAt(x: number, y: number, box: { width: number; height: number }) {
	const across = x > box.width / 2 ? `right: ${box.width - x + 12}px` : `left: ${x + 12}px`;
	const down = y > box.height / 2 ? `bottom: ${box.height - y + 12}px` : `top: ${y + 12}px`;
	return `${across}; ${down}`;
}

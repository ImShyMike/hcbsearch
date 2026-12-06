// One clock for every relative time on a page, measured on the server's clock
// and snapped to whole seconds. Everything waiting for the same second wakes
// from the same timer, so counters that change together change in one frame.

let offset = 0; // server time minus local time

/** Call with the time the server made the page data. */
export function syncClock(serverNow: Date | string) {
	offset = new Date(serverNow).getTime() - Date.now();
}

/** The current server time, rounded down to a whole second. */
export const clockNow = () => Math.floor((Date.now() + offset) / 1000) * 1000;

const waiting = new Map<number, { timer: ReturnType<typeof setTimeout>; fns: Set<() => void> }>();

/** Runs fn at server time t (rounded up to a whole second). Returns a cancel function. */
export function wakeAt(t: number, fn: () => void) {
	const at = Math.ceil(t / 1000) * 1000;
	let entry = waiting.get(at);
	if (!entry) {
		const fns = new Set<() => void>();
		// A few ms late, so the second has surely started.
		const timer = setTimeout(() => {
			waiting.delete(at);
			for (const f of fns) f();
		}, Math.max(0, at - (Date.now() + offset)) + 5);
		entry = { timer, fns };
		waiting.set(at, entry);
	}
	entry.fns.add(fn);
	const mine = entry;
	return () => {
		mine.fns.delete(fn);
		if (!mine.fns.size && waiting.get(at) === mine) {
			clearTimeout(mine.timer);
			waiting.delete(at);
		}
	};
}

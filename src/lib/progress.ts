// Speed and ETA for the status page's progress bars, worked out in the browser
// from the values it saw on each refresh.

export interface Sample {
	t: number; // server time, ms
	v: number;
}

const WINDOW = 15 * 60_000;
const MIN_SPAN = 60_000;

/** Adds a sample and drops ones older than the window (keeping one just before it). */
export function addSample(samples: Sample[], t: number, v: number): Sample[] {
	const last = samples.at(-1);
	const next = last && last.t >= t ? samples : [...samples, { t, v }];
	const firstInWindow = next.findIndex((s) => s.t >= t - WINDOW);
	return next.slice(Math.max(0, firstInWindow - 1));
}

/** The change between the last two samples. */
export function lastChange(samples: Sample[]): number | null {
	return samples.length < 2 ? null : samples.at(-1)!.v - samples.at(-2)!.v;
}

export type Eta =
	| { kind: 'done' }
	| { kind: 'measuring' }
	| { kind: 'stalled' }
	| { kind: 'eta'; ms: number };

/** Time left to reach total at the speed seen over the window. */
export function eta(samples: Sample[], total: number | null): Eta {
	const last = samples.at(-1);
	if (!last || !total) return { kind: 'measuring' };
	if (last.v >= total) return { kind: 'done' };
	const first = samples[0];
	if (last.t - first.t < MIN_SPAN) return { kind: 'measuring' };
	const perMs = (last.v - first.v) / (last.t - first.t);
	if (perMs <= 0) return { kind: 'stalled' };
	return { kind: 'eta', ms: (total - last.v) / perMs };
}

/** "about 3h 20m", "about 12m", "under a minute". */
export function durationLabel(ms: number) {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 1) return 'under a minute';
	if (minutes < 60) return `about ${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 48) return `about ${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`;
	return `about ${Math.round(hours / 24)} days`;
}

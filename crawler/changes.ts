const HOUR = 3_600_000;

/**
 * How many times this process stored something new, by what the re-checks read. Crawls rewrite rows that
 * are the same as before, and those don't count.
 *   ledger  transactions, from a ledger or the feed
 *   feed    card swipes in the activity feed
 *   cards   issued cards
 *   grants  card grants and their spending
 *   orgs    new organizations and new names
 */
const versions = { ledger: 0, feed: 0, cards: 0, grants: 0, orgs: 0 };

export type Source = keyof typeof versions;

/** Call it after the write, so a re-check that's already running goes again. */
export function changed(source: Source, really: unknown = true) {
	if (really) versions[source]++;
}

/**
 * Wraps a re-check that reads whole tables: it's skipped (null) while nothing it reads has changed since it
 * last ran, but runs at least every `maxAge` for what isn't counted, like dates passing. With `settled`, a
 * run only counts once its result says there's no work left.
 */
export function whenChanged<T, A extends unknown[]>(
	sources: Source[],
	run: (...args: A) => Promise<T>,
	{ maxAge = 24 * HOUR, settled = () => true }: { maxAge?: number; settled?: (result: T) => boolean } = {}
) {
	let seen: string | null = null;
	let ranAt = 0;
	return async (...args: A): Promise<T | null> => {
		const now = sources.map((s) => versions[s]).join();
		if (now === seen && Date.now() - ranAt < maxAge) return null;
		const result = await run(...args);
		seen = settled(result) ? now : null;
		ranAt = Date.now();
		return result;
	};
}

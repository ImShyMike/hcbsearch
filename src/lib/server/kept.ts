// Results that take a while to work out and don't need to be up to the second. Each is kept for `ms`;
// after that the kept one is still returned while a new one loads, so only the first call after a
// restart waits. Nothing is worked out again until someone asks.

const MAX_KEYS = 200;

export function kept<A extends unknown[], T>(ms: number, compute: (...args: A) => Promise<T>, key: (...args: A) => string = () => '') {
	const store = new Map<string, { at: number; value?: T; loading?: Promise<T> }>();
	return (...args: A): Promise<T> => {
		const k = key(...args);
		let entry = store.get(k);
		if (!entry) {
			// Insertion order, so the first key is the one asked for longest ago.
			if (store.size >= MAX_KEYS) store.delete(store.keys().next().value!);
			entry = { at: 0 };
			store.set(k, entry);
		}
		const e = entry;
		const load = () =>
			(e.loading ??= compute(...args)
				.then((value) => {
					e.value = value;
					e.at = Date.now();
					return value;
				})
				.finally(() => {
					e.loading = undefined;
				}));
		if (e.value === undefined) return load();
		if (Date.now() - e.at > ms) load().catch((err) => console.error('refreshing a kept result failed:', err));
		return Promise.resolve(e.value);
	};
}

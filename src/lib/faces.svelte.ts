// Photos and logos for chart lists that only carry ids, fetched as rows show up.

export class Faces {
	users = $state.raw<Record<string, string | null>>({});
	orgs = $state.raw<Record<string, string | null>>({});
	#asked = new Set<string>();

	/** Fetches the ones not asked for yet; a failed fetch can be asked again. */
	async need(users: string[], slugs: string[]) {
		const u = users.filter((id) => !this.#asked.has(`u:${id}`));
		const o = slugs.filter((s) => !this.#asked.has(`o:${s}`));
		if (!u.length && !o.length) return;
		const keys = [...u.map((id) => `u:${id}`), ...o.map((s) => `o:${s}`)];
		for (const k of keys) this.#asked.add(k);
		try {
			const res = await fetch(`/api/faces?u=${encodeURIComponent(u.join(','))}&o=${encodeURIComponent(o.join(','))}`);
			const got = await res.json();
			this.users = { ...this.users, ...got.users };
			this.orgs = { ...this.orgs, ...got.orgs };
		} catch {
			for (const k of keys) this.#asked.delete(k);
		}
	}
}

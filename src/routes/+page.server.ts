import { redirect } from '@sveltejs/kit';
import { readParams, search } from '#lib/server/search.ts';
import { preview, searchMode } from '#lib/server/modes.ts';
import { feedRows } from '#lib/server/feed.ts';
import { searchSubject } from '#lib/server/subject.ts';
import { isSearchMode, modeHref } from '#lib/search/modes.ts';
import { inMode } from '#lib/search/syntax.ts';
import { isPlainText } from '#lib/search/query.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const mode = url.searchParams.get('mode');
	const params = readParams(url);

	// "robotics in:orgs" is the organization search for "robotics".
	const picked = inMode(params.q);
	if (picked) redirect(303, modeHref(picked.mode, picked.q));

	// The front page: a search box and what just happened.
	if (!mode && !params.q.trim() && url.searchParams.size === 0) {
		return { home: true as const, recent: await feedRows({ limit: 12 }), now: new Date() };
	}

	// Plain words also match names, so every kind gets a count, and the first page shows the top names.
	const plain = isPlainText(params.q);
	if (isSearchMode(mode) && mode !== 'transactions') {
		const [modeResult, names] = await Promise.all([searchMode(mode, params.q, params.page), plain ? preview(params.q, 0) : null]);
		return { home: false as const, mode, modeResult, result: null, names, txnCount: null, subject: null };
	}
	const [result, names, subject] = await Promise.all([
		search(params),
		plain ? preview(params.q, params.page === 1 ? 4 : 0) : null,
		searchSubject(params.q)
	]);
	return { home: false as const, mode: 'transactions' as const, modeResult: null, result, names, txnCount: result.totals.count, subject };
};

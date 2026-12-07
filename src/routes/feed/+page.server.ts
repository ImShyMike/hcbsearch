import { isActivityGroup } from '#lib/activity.ts';
import { cursorOf, feedRows, parseCursor } from '#lib/server/feed.ts';
import type { PageServerLoad } from './$types';

const PER_PAGE = 100;

export const load: PageServerLoad = async ({ url }) => {
	const kindParam = url.searchParams.get('kind');
	const kind = isActivityGroup(kindParam) ? kindParam : null;
	const before = parseCursor(url.searchParams.get('before'));

	const rows = await feedRows({ kind, before, limit: PER_PAGE + 1 });
	const page = rows.slice(0, PER_PAGE);
	const last = page.at(-1);
	return {
		rows: page,
		kind,
		next: rows.length > PER_PAGE && last ? cursorOf(last) : null,
		paged: before !== null
	};
};

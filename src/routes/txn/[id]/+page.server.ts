import { error } from '@sveltejs/kit';
import { loadTxn } from '#lib/server/txn.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const txn = await loadTxn(params.id);
	if (!txn) error(404, 'Transaction not found');
	return txn;
};

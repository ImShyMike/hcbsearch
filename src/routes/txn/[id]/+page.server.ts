import { error } from '@sveltejs/kit';
import { loadTxn } from '#lib/server/txn.ts';
import { FINES_ORG, fineFor } from '#lib/server/fines.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const txn = await loadTxn(params.id);
	if (!txn) error(404, 'Transaction not found');
	// A fine shows up on the Fines org's side and on the YSWS side that paid it.
	const t = txn.txn;
	const finesSide = t.org_slug === FINES_ORG || t.counterparty_slug === FINES_ORG;
	const fine = finesSide ? await fineFor([t.id, t.linked_id]) : null;
	return { ...txn, fine, finesSide };
};

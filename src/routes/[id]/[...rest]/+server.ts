import { error, redirect } from '@sveltejs/kit';
import { resolveId } from '#lib/server/resolve.ts';
import type { RequestHandler } from './$types';

// Paste an HCB id after the slash (/act_nbCDbBm, /crd_..., /macondo) or swap
// hcb.hackclub.com for this site in an HCB link: /hcb/<id> and
// /grants/<id>/spending work too, and an org's subpages land on the org.
export const GET: RequestHandler = async ({ params }) => {
	const first = params.rest.split('/')[0];
	const id =
		params.id === 'hcb' && first ? `txn_${first}` : params.id === 'grants' && first ? first : params.id;
	const to = await resolveId(id);
	if (!to) error(404, 'Nothing here matches that id');
	redirect(302, to);
};

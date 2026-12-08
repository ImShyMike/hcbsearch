import { error, redirect } from '@sveltejs/kit';
import { resolveId } from '#lib/server/resolve.ts';
import type { PageServerLoad } from './$types';

// Paste an HCB id after the slash (/act_nbCDbBm, /crd_..., /macondo) or swap
// hcb.hackclub.com for this site in an HCB link: /hcb/<id> and
// /grants/<id>/spending work too, and an org's subpages land on the org.
// A page rather than an endpoint, so an id that matches nothing gets the site's 404 page.
export const load: PageServerLoad = async ({ params }) => {
	const first = params.rest.split('/')[0];
	const id =
		params.id === 'hcb' && first ? `txn_${first}` : params.id === 'grants' && first ? first : params.id;
	const to = await resolveId(id);
	if (!to) error(404, 'Nothing here matches that id');
	redirect(302, to);
};

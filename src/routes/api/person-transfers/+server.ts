// A person's transfers between orgs and their orgs, for the transfer chart.
import { error, json } from '@sveltejs/kit';
import { personTransfers } from '#lib/server/transfers.ts';
import { findUser } from '#lib/server/users.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const id = url.searchParams.get('u') ?? '';
	const user = /^usr_[A-Za-z0-9]{1,20}$/.test(id) ? await findUser(id) : null;
	if (!user) error(404, 'User not found');
	return json({ user, ...(await personTransfers(user.id)) }, { headers: { 'x-robots-tag': 'noindex' } });
};

// The transfers page used to live at /graph: old links still work.
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => redirect(308, `/transfers${url.search}`);

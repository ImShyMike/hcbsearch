import { families } from '#lib/server/charts.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ orgs: await families() });

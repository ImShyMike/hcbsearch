import { moneyClock } from '#lib/server/charts.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ cells: await moneyClock() });

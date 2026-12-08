import { peopleNetwork } from '#lib/server/charts.ts';
import type { LayoutServerLoad } from './$types';

// The network sits in the layout, so picking a person (?u=) loads only their money.
export const load: LayoutServerLoad = async () => peopleNetwork();

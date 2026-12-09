// Whether the app is still loading its slow pages once after a start (scripts/start.ts).
// start.ts and the built app each load their own copy of this file, so the flag lives on globalThis.

const KEY = Symbol.for('hcbsearch.warming');
const store = globalThis as unknown as Record<symbol, boolean | undefined>;

export const warming = () => store[KEY] === true;

export function setWarming(on: boolean) {
	store[KEY] = on;
}

import { replayFigures } from '#lib/server/replay.ts';

export async function load() {
	return { figures: await replayFigures() };
}

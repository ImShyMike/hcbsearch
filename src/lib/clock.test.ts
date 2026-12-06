import { expect, test } from 'bun:test';
import { clockNow, syncClock, wakeAt } from './clock.ts';

test('callbacks for the same second share one wake-up', async () => {
	syncClock(new Date());
	const order: string[] = [];
	const now = clockNow();
	wakeAt(now + 200, () => order.push('a'));
	wakeAt(now + 900, () => order.push('b')); // same whole second as a
	const cancel = wakeAt(now + 500, () => order.push('c'));
	cancel();
	await new Promise((r) => setTimeout(r, 1100));
	expect(order).toEqual(['a', 'b']);
	expect(clockNow() % 1000).toBe(0);
});

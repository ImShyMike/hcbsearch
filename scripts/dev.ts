// `bun run dev`: migrations, the Vite dev server and the worker. Set WORKER=0 to skip the worker.
// Ctrl+C or SIGTERM stops both cleanly.
import { migrate } from '../crawler/migrate';
import { startWorker, stopWorker } from '../crawler/worker';
import { sql } from '../src/lib/server/db';
import { onStop } from './stop';

await migrate();
const vite = Bun.spawn(['bunx', '--bun', 'vite', 'dev', ...process.argv.slice(2)], {
	stdio: ['inherit', 'inherit', 'inherit']
});
let stopping = false;
onStop(async () => {
	stopping = true;
	vite.kill('SIGTERM');
	await Promise.all([stopWorker(), vite.exited]);
	await sql.end({ timeout: 5 });
});
// Vite quitting on its own (a crash, `q` in its prompt) stops the rest too.
void vite.exited.then(() => stopping || process.kill(process.pid, 'SIGTERM'));
if (process.env.WORKER !== '0') await startWorker();

// `bun run dev`: migrations, the Vite dev server and the worker.
// Set WORKER=0 to skip the worker.
import { migrate } from '../crawler/migrate';
import { startWorker } from '../crawler/worker';

await migrate();
const vite = Bun.spawn(['bunx', '--bun', 'vite', 'dev', ...process.argv.slice(2)], {
	stdio: ['inherit', 'inherit', 'inherit']
});
process.on('exit', () => vite.kill());
if (process.env.WORKER !== '0') await startWorker();
else await vite.exited;

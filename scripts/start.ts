// `bun run start` builds, then runs this; `bun run serve` runs it on the build that's there.
// Migrations, the web app (built) and the worker in one process. Set WORKER=0 to serve the web app only.
// PORT defaults to 3000, HOST to localhost.
//
// SIGTERM or Ctrl+C stops it cleanly: the server stops taking connections and finishes the requests it has
// (up to SHUTDOWN_TIMEOUT seconds), the worker hands its jobs back, and the process exits. A new process can
// start while the old one stops: its worker waits for the old one's lock.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { migrate } from '../crawler/migrate';
import { startWorker, stopWorker } from '../crawler/worker';
import { sql } from '../src/lib/server/db';
import { onStop } from './stop';

const server = join(import.meta.dir, '..', 'build', 'index.js');
if (!existsSync(server)) {
	console.error('No build found. Run `bun run build` first (`bun run start` does both).');
	process.exit(1);
}

process.env.HOST ??= '127.0.0.1';
// Full links (link previews, the sitemap) start with ORIGIN. Behind a proxy, set it to the public address.
process.env.ORIGIN ??= `http://localhost:${process.env.PORT ?? 3000}`;
// How long a stop waits for open requests. adapter-node reads it when the server is imported.
process.env.SHUTDOWN_TIMEOUT ??= '10';
const timeout = Number(process.env.SHUTDOWN_TIMEOUT);

let serving = false;
// adapter-node closes the server on the same signals, then emits this once the last request is done.
const served = new Promise<void>((resolve) => process.once('sveltekit:shutdown' as 'exit', () => resolve()));
onStop(async () => {
	await Promise.all([stopWorker(), serving ? Promise.race([served, Bun.sleep((timeout + 1) * 1000)]) : null]);
	await sql.end({ timeout: 5 });
}, timeout + 10);

await migrate();
await import(server);
serving = true;
if (process.env.WORKER !== '0') await startWorker({ waitForLock: true });

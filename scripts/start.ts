// `bun run start`: migrations, the web app (built) and the worker in one process.
// Set WORKER=0 to serve the web app only. PORT defaults to 3000, HOST to localhost.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { migrate } from '../crawler/migrate';
import { startWorker } from '../crawler/worker';

const server = join(import.meta.dir, '..', 'build', 'index.js');
if (!existsSync(server)) {
	console.error('No build found. Run `bun run build` first (`bun run start` does both).');
	process.exit(1);
}

process.env.HOST ??= '127.0.0.1';
// Full links (link previews, the sitemap) start with ORIGIN. Behind a proxy, set it to the public address.
process.env.ORIGIN ??= `http://localhost:${process.env.PORT ?? 3000}`;
await migrate();
await import(server);
if (process.env.WORKER !== '0') await startWorker();

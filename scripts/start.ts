// `bun run start` builds a new version and takes over from the one running on the same port, so running it
// again is how to restart or deploy. `bun run serve` does the same with the newest build there is.
// Migrations, the web app and the worker run in one process. Set WORKER=0 to serve the web app only.
// PORT defaults to 3000, HOST to localhost.
//
// Each build goes in its own folder under builds/: pages load parts of the build as they're needed, so a
// running server's files must never change. SIGTERM or Ctrl+C stops a server cleanly: it stops taking
// connections and finishes the requests it has (up to SHUTDOWN_TIMEOUT seconds), the worker hands its jobs
// back, and the process exits.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { migrate } from '../crawler/migrate';
import { startWorker, stopWorker } from '../crawler/worker';
import { sql } from '../src/lib/server/db';
import { setWarming } from '../src/lib/server/ready';
import { onStop } from './stop';

const root = join(import.meta.dir, '..');
const builds = join(root, 'builds');
const KEEP = 2;

process.env.HOST ??= '127.0.0.1';
process.env.PORT ??= '3000';
// Full links (link previews, the sitemap) start with ORIGIN. Behind a proxy, set it to the public address.
process.env.ORIGIN ??= `http://localhost:${process.env.PORT}`;
// How long a stop waits for open requests. adapter-node reads it when the server is imported.
process.env.SHUTDOWN_TIMEOUT ??= '10';
const timeout = Number(process.env.SHUTDOWN_TIMEOUT);

const listBuilds = () => (existsSync(builds) ? readdirSync(builds).filter((d) => existsSync(join(builds, d, 'index.js'))).sort() : []);

let dir: string;
if (process.argv[2] === 'build') {
	dir = join(builds, new Date().toISOString().replace(/[:.]/g, '-'));
	const built = Bun.spawnSync([process.execPath, 'run', 'build'], {
		cwd: root,
		env: { ...process.env, BUILD_OUT: relative(root, dir) },
		stdout: 'inherit',
		stderr: 'inherit'
	});
	if (built.exitCode !== 0) process.exit(built.exitCode || 1);
} else {
	const newest = listBuilds().at(-1);
	dir = newest ? join(builds, newest) : join(root, 'build');
}
if (!existsSync(join(dir, 'index.js'))) {
	console.error('No build found. `bun run start` builds one.');
	process.exit(1);
}

// Each running server writes its pid and build folder in .run/, one file per port.
const run = join(root, '.run');
const pidFile = join(run, `server-${process.env.PORT}.pid`);
const readRun = (file: string) => {
	const [pid, folder] = (existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n');
	return { pid: Number(pid) || 0, folder: folder ?? '' };
};
const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
// The server this one replaces: the last one started on this port, if it's still running.
async function stopPrevious() {
	const { pid } = readRun(pidFile);
	if (!pid || pid === process.pid || !alive(pid)) return;
	// A pid can be reused once its process is gone, so only stop it if it's still one of these.
	const cmd = existsSync(`/proc/${pid}/cmdline`) ? readFileSync(`/proc/${pid}/cmdline`, 'utf8') : 'scripts/start.ts';
	if (!cmd.includes('scripts/start.ts')) return;
	console.log(`stopping the server on port ${process.env.PORT} (pid ${pid})`);
	process.kill(pid, 'SIGTERM');
	const until = Date.now() + (timeout + 15) * 1000;
	while (alive(pid) && Date.now() < until) await Bun.sleep(100);
}

let serving = false;
// adapter-node closes the server on the same signals, then emits this once the last request is done.
const served = new Promise<void>((resolve) => process.once('sveltekit:shutdown' as 'exit', () => resolve()));
onStop(async () => {
	await Promise.all([stopWorker(), serving ? Promise.race([served, Bun.sleep((timeout + 1) * 1000)]) : null]);
	await sql.end({ timeout: 5 });
	if (readRun(pidFile).pid === process.pid) rmSync(pidFile);
}, timeout + 10);

await stopPrevious();
await migrate();
setWarming(true);
await import(join(dir, 'index.js'));
serving = true;
mkdirSync(run, { recursive: true });
writeFileSync(pidFile, `${process.pid}\n${dir}`);
console.log(`serving ${relative(root, dir)} on http://${process.env.HOST}:${process.env.PORT}`);

// Pages whose numbers take seconds to work out. They're kept for a few minutes once worked out, so loading
// each one now means the first visitors don't wait. /healthz answers 503 until this is done, so a host that
// waits for a healthy check only sends visitors here once it's warm. Gives up after WARM_LIMIT.
const WARM = ['/?mode=transactions', '/stats', '/status', '/merchants', '/rankings', '/transfers', '/charts/people', '/charts/grants', '/api/replay', '/charts/replay'];
const WARM_LIMIT = 30_000;
async function warm() {
	const started = Date.now();
	const host = ['0.0.0.0', '::'].includes(process.env.HOST!) ? '127.0.0.1' : process.env.HOST!.includes(':') ? `[${process.env.HOST}]` : process.env.HOST;
	for (const path of WARM) {
		const left = started + WARM_LIMIT - Date.now();
		if (left <= 0) break;
		await fetch(`http://${host}:${process.env.PORT}${path}`, { signal: AbortSignal.timeout(left) })
			.then((r) => r.arrayBuffer())
			.catch(() => {});
	}
	setWarming(false);
	console.log(`warmed up in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}
// Not awaited: the worker below can wait a while for the old server's lock.
void warm();

// Old builds go, but the one before stays in case it's needed again, and so do ones other ports serve.
const inUse = new Set(
	readdirSync(run)
		.map((f) => readRun(join(run, f)))
		.filter((r) => alive(r.pid))
		.map((r) => r.folder)
);
const old = listBuilds().filter((d) => !inUse.has(join(builds, d)));
for (const d of old.slice(0, Math.max(0, old.length - (KEEP - 1)))) rmSync(join(builds, d), { recursive: true, force: true });

if (process.env.WORKER !== '0') await startWorker({ waitForLock: true });

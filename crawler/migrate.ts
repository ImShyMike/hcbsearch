import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from '../src/lib/server/db';

const dir = join(import.meta.dir, '..', 'db', 'migrations');

// Not the worker's lock id (crawler/worker.ts).
const LOCK_ID = 7_313_002;

/** Applies new migrations. Processes starting together take turns, so each migration runs once. */
export async function migrate() {
	const lock = await sql.reserve();
	try {
		await lock`select pg_advisory_lock(${LOCK_ID})`;
		await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
		const applied = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map((r) => r.name));
		for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
			if (applied.has(name)) continue;
			const text = await readFile(join(dir, name), 'utf8');
			await sql.begin(async (tx) => {
				await tx.unsafe(text);
				await tx`insert into schema_migrations (name) values (${name})`;
			});
			console.log(`applied ${name}`);
		}
	} finally {
		await lock`select pg_advisory_unlock(${LOCK_ID})`.catch(() => {});
		lock.release();
	}
}

if (import.meta.main) {
	await migrate();
	await sql.end();
}

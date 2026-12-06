import postgres from 'postgres';

// DATABASE_URL wins; otherwise use the local Postgres over its unix socket.
export const sql = process.env.DATABASE_URL
	? postgres(process.env.DATABASE_URL, { onnotice: () => {} })
	: postgres({ host: '/run/postgresql', database: 'hcbsearch', onnotice: () => {} });

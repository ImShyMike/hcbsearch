import { sql } from './db.ts';

let totals: { at: number; orgs: number; txns: number } | null = null;

/** Site-wide counts for the header and the site's link preview, refreshed every 10 minutes. */
export async function siteTotals() {
	if (totals && Date.now() - totals.at < 10 * 60_000) return totals;
	const [r] = await sql<{ orgs: number; txns: number }[]>`
		select
			(select count(*) from orgs where not stale and not coalesce(demo_mode, false))::int as orgs,
			(select count(*) from transactions where deleted_at is null and not ledger_dup and not never_settled)::int as txns
	`;
	totals = { at: Date.now(), ...r };
	return totals;
}

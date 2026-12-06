const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const money = (cents: number) => usd.format(cents / 100);

export function signedMoney(cents: number) {
	return cents > 0 ? `+${money(cents)}` : money(cents);
}

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const date = (d: string | null) => (d ? dateFmt.format(new Date(d + 'T00:00:00Z')) : '');

export const count = (n: number) => n.toLocaleString('en-US');

export const typeLabel = (t: string | null) => (t ?? 'unknown').replace(/_/g, ' ');

/** HCB's own page for a transaction. Needs an HCB sign-in. */
export const hcbTxnUrl = (id: string) => `https://hcb.hackclub.com/hcb/${id.replace(/^txn_/, '')}`;

export const hcbOrgUrl = (slug: string) => `https://hcb.hackclub.com/${slug}`;

const CATEGORIES: Record<string, string> = {
	hack_club_hq: 'Hack Club HQ',
	hack_club: 'Hack Club',
	robotics_team: 'Robotics team',
	hackathon: 'Hackathon',
	climate: 'Climate',
	nonprofit: 'Nonprofit'
};

export const categoryLabel = (c: string) => CATEGORIES[c] ?? c.replace(/_/g, ' ');

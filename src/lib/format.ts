const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const money = (cents: number) => usd.format(cents / 100);

export function signedMoney(cents: number) {
	return cents > 0 ? `+${money(cents)}` : money(cents);
}

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const date = (d: string | null) => (d ? dateFmt.format(new Date(d + 'T00:00:00Z')) : '');

export const count = (n: number) => n.toLocaleString('en-US');

const TYPE_LABELS: Record<string, string> = { card_charge: 'card swipe', card_force_capture: 'card swipe', hcb_fee: 'HCB fee', ach_transfer: 'ACH transfer' };
export const typeLabel = (t: string | null) => (t && TYPE_LABELS[t]) ?? (t ?? 'unknown').replace(/_/g, ' ');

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

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The unit an elapsed time is shown in: seconds, then minutes, hours and days. */
const agoUnit = (ms: number) => (ms < MINUTE ? SECOND : ms < HOUR ? MINUTE : ms < DAY ? HOUR : DAY);

/** "8s ago", "5m ago", "3h ago", "2d ago". Rounds down. */
export function agoLabel(ms: number) {
	const unit = agoUnit(Math.max(0, ms));
	const suffix = unit === SECOND ? 's' : unit === MINUTE ? 'm' : unit === HOUR ? 'h' : 'd';
	return `${Math.floor(Math.max(0, ms) / unit)}${suffix} ago`;
}

/** How long until agoLabel(ms) shows something else. */
export function msUntilAgoChanges(ms: number) {
	const unit = agoUnit(Math.max(0, ms));
	return unit - (Math.max(0, ms) % unit);
}

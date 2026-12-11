const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const money = (cents: number) => usd.format(cents / 100);

export function signedMoney(cents: number) {
	return cents > 0 ? `+${money(cents)}` : money(cents);
}

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const date = (d: string | null) => (d ? dateFmt.format(new Date(d + 'T00:00:00Z')) : '');

export const count = (n: number) => n.toLocaleString('en-US');

const TYPE_LABELS: Record<string, string> = { card_charge: 'card transaction', card_force_capture: 'card transaction', hcb_fee: 'HCB fee', ach_transfer: 'ACH transfer', paypal_transfer: 'PayPal transfer', wise_transfer: 'Wise transfer' };
export const typeLabel = (t: string | null) => (t && TYPE_LABELS[t]) ?? (t ?? 'unknown').replace(/_/g, ' ');

/** HCB's own page for a transaction. Needs an HCB sign-in. */
export const hcbTxnUrl = (id: string) => `https://hcb.hackclub.com/hcb/${id.replace(/^txn_/, '')}`;

export const merchantHref = (name: string, exact = false) => `/merchant/${encodeURIComponent(name)}${exact ? '?exact' : ''}`;

export const payeeHref = (name: string) => `/payee/${encodeURIComponent(name)}`;
/** Money sent to someone outside HCB, which has a payee page. */
export const PAYMENT_TYPES = ['ach_transfer', 'check', 'wire_transfer', 'wise_transfer', 'paypal_transfer'];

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

export type Tone = 'bad' | 'wait' | 'off' | null;

// Statuses from HCB's records, payments, cards and grants, lowercased with spaces.
const BAD = new Set(['rejected', 'declined', 'failed', 'stopped', 'reversed', 'errored', 'fraudulent', 'canceled', 'returned']);
const WAIT = new Set([
	'pending',
	'intended',
	'pending void',
	'pending approval',
	'pending deposit',
	'in transit',
	'processing',
	'awaiting recipient',
	'submitted',
	'manual submission required',
	'open',
	'approved',
	'sent',
	'issued',
	'invited',
	'frozen'
]);
const OFF = new Set(['expired', 'released', 'inactive', 'refunded', 'void', 'voided', 'converted to reimbursement']);

/**
 * How a row with this status should look: bad (it didn't go through), wait (still under way), off (over, nothing
 * wrong) or plain. A canceled card or a returned card grant is how most of them end, and a reversed card charge
 * gave the money back, so those are off rather than bad.
 */
export function statusTone(status: string | null | undefined, kind?: string): Tone {
	if (!status) return null;
	const s = status.toLowerCase().replace(/_/g, ' ');
	if ((kind === 'card' && s === 'canceled') || (kind === 'grant' && s === 'returned') || (kind === 'charge' && s === 'reversed'))
		return 'off';
	if (BAD.has(s)) return 'bad';
	if (WAIT.has(s)) return 'wait';
	if (OFF.has(s)) return 'off';
	return null;
}

/**
 * The class for a status word: red when it didn't go through, amber while it's under way, green for live cards and
 * grants, blue for frozen ones. Finished and ended states stay plain, so the words that need a look stand out.
 */
export function statusInk(status: string | null | undefined, kind?: string) {
	const s = status?.toLowerCase().replace(/_/g, ' ');
	if (s === 'active') return 'ink-good';
	if (s === 'frozen') return 'ink-ice';
	const tone = statusTone(status, kind);
	return tone === 'bad' ? 'ink-bad' : tone === 'wait' ? 'ink-wait' : '';
}

/** The class for a transaction row: pending ones wait, then like HCB, green for money in and red for money out. */
export function txnClass(t: { amount_cents: number | null; pending?: boolean }) {
	if (t.pending) return 'tone-wait';
	const cents = t.amount_cents ?? 0;
	return cents > 0 ? 'tone-in' : cents < 0 ? 'tone-out' : '';
}

/** The class for a table row with this status. */
export const toneClass = (status: string | null | undefined, kind?: string) => {
	const tone = statusTone(status, kind);
	return tone ? `tone-${tone}` : '';
};

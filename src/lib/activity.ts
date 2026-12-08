// Names for HCB's activity event keys, and the groups the feed filters by.

const LABELS: Record<string, string> = {
	'raw_pending_stripe_transaction.create': 'Card transaction',
	'donation.paid': 'Donation',
	'invoice.create': 'Invoice sent',
	'invoice.paid': 'Invoice paid',
	'disbursement.create': 'HCB transfer',
	'disbursement.rejected': 'HCB transfer rejected',
	'ach_transfer.create': 'ACH transfer',
	'ach_transfer.rejected': 'ACH transfer rejected',
	'ach_transfer.failed': 'ACH transfer failed',
	'wire.create': 'Wire',
	'wire.rejected': 'Wire rejected',
	'wire.failed': 'Wire failed',
	'wise_transfer.create': 'Wise transfer',
	'wise_transfer.rejected': 'Wise transfer rejected',
	'paypal_transfer.create': 'PayPal transfer',
	'paypal_transfer.rejected': 'PayPal transfer rejected',
	'increase_check.create': 'Check',
	'increase_check.rejected': 'Check rejected',
	'check_deposit.create': 'Check deposit',
	'reimbursement_report.create': 'Reimbursement report',
	'reimbursement_report.review_requested': 'Reimbursement sent for review',
	'reimbursement_report.approved': 'Reimbursement approved',
	'reimbursement_expense.approved': 'Reimbursement expense approved',
	'comment.create': 'Comment',
	'comment.update': 'Comment edited',
	'comment.destroy': 'Comment deleted',
	'organizer_position_invite.create': 'Team invite',
	'event.create': 'Organization created'
};

/** "raw_pending_stripe_transaction.create" → "Card transaction". Unknown keys get a readable fallback. */
export function activityLabel(key: string): string {
	if (LABELS[key]) return LABELS[key];
	const s = key.replace(/^raw_/, '').replace(/[._]/g, ' ');
	return s.charAt(0).toUpperCase() + s.slice(1);
}

export const ACTIVITY_GROUPS = {
	card: { label: 'Card transactions', prefixes: ['raw_pending_stripe_transaction.'] },
	money: {
		label: 'Money',
		prefixes: [
			'donation.',
			'invoice.',
			'disbursement.',
			'ach_transfer.',
			'wire.',
			'wise_transfer.',
			'paypal_transfer.',
			'increase_check.',
			'check_deposit.'
		]
	},
	reimbursements: { label: 'Reimbursements', prefixes: ['reimbursement_'] },
	comments: { label: 'Comments', prefixes: ['comment.'] },
	team: { label: 'Team invites', prefixes: ['organizer_position_invite.'] },
	orgs: { label: 'New organizations', prefixes: ['event.create'] }
} as const;

export type ActivityGroup = keyof typeof ACTIVITY_GROUPS;

export const isActivityGroup = (s: string | null): s is ActivityGroup => s !== null && Object.hasOwn(ACTIVITY_GROUPS, s);

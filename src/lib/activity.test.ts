import { expect, test } from 'bun:test';
import { activityLabel, isActivityGroup } from './activity';

test('activityLabel names known keys and falls back for new ones', () => {
	expect(activityLabel('raw_pending_stripe_transaction.create')).toBe('Card transaction');
	expect(activityLabel('donation.paid')).toBe('Donation');
	expect(activityLabel('raw_stripe_card.freeze')).toBe('Stripe card freeze');
});

test('isActivityGroup only accepts the feed groups', () => {
	expect(isActivityGroup('card')).toBe(true);
	expect(isActivityGroup('toString')).toBe(false);
	expect(isActivityGroup(null)).toBe(false);
});

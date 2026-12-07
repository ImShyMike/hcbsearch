import { describe, expect, test } from 'bun:test';
import { agoLabel, msUntilAgoChanges, statusTone } from './format.ts';

describe('agoLabel', () => {
	test('picks the unit and rounds down', () => {
		expect(agoLabel(0)).toBe('0s ago');
		expect(agoLabel(59_999)).toBe('59s ago');
		expect(agoLabel(60_000)).toBe('1m ago');
		expect(agoLabel(3_599_999)).toBe('59m ago');
		expect(agoLabel(3_600_000)).toBe('1h ago');
		expect(agoLabel(86_400_000 * 2.5)).toBe('2d ago');
	});

	test('clock skew never shows a negative time', () => {
		expect(agoLabel(-5000)).toBe('0s ago');
	});
});

describe('msUntilAgoChanges', () => {
	test('waits for the next boundary of the shown unit', () => {
		expect(msUntilAgoChanges(8_200)).toBe(800);
		expect(msUntilAgoChanges(59_500)).toBe(500);
		expect(msUntilAgoChanges(5 * 60_000 + 15_000)).toBe(45_000);
		expect(msUntilAgoChanges(3 * 3_600_000 + 60_000)).toBe(3_540_000);
	});

	test('the label really changes at that moment', () => {
		for (const ms of [0, 999, 8_200, 59_999, 61_000, 3_599_000, 7_200_123, 90_000_000]) {
			const next = ms + msUntilAgoChanges(ms);
			expect(agoLabel(next)).not.toBe(agoLabel(ms));
			expect(agoLabel(next - 1)).toBe(agoLabel(ms));
		}
	});
});

describe('statusTone', () => {
	test('went wrong, under way, over, fine', () => {
		expect(statusTone('Rejected')).toBe('bad');
		expect(statusTone('Stopped')).toBe('bad');
		expect(statusTone('in_transit')).toBe('wait');
		expect(statusTone('Awaiting recipient')).toBe('wait');
		expect(statusTone('Expired')).toBe('off');
		expect(statusTone('Successful')).toBe(null);
		expect(statusTone(null)).toBe(null);
	});
	test('a canceled card or returned grant is a normal ending', () => {
		expect(statusTone('canceled', 'card')).toBe('off');
		expect(statusTone('Returned', 'grant')).toBe('off');
		expect(statusTone('canceled', 'transfer')).toBe('bad');
		expect(statusTone('returned', 'check_deposit')).toBe('bad');
	});
});

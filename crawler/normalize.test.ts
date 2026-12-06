import { describe, expect, test } from 'bun:test';
import { activityRow, objectRow, objectUsers } from './normalize';

describe('objectRow', () => {
	test('drops anonymous donors, raw included', () => {
		const row = objectRow(
			{
				id: 'don_1',
				object: 'donation',
				amount_cents: 500,
				donor: { name: 'Real Name', anonymous: true, avatar: 'https://gravatar.com/x' },
				date: '2026-12-06T04:54:38Z',
				status: 'in_transit'
			},
			'org_a',
			'donations'
		);
		expect(row.name).toBe('Anonymous');
		expect(JSON.stringify(row.raw)).not.toContain('Real Name');
		expect(JSON.stringify(row.raw)).not.toContain('gravatar');
		expect(row.kind).toBe('donation');
		expect(row.happened_at).toBe('2026-12-06T04:54:38Z');
	});

	test('cards: owner, name and issue time', () => {
		const o = {
			id: 'crd_1',
			name: 'Travel',
			issued_at: '2026-11-18T23:31:24Z',
			owner: { id: 'usr_1', full_name: 'Dani' }
		};
		const row = objectRow(o, 'org_a', 'cards');
		expect(row).toMatchObject({ kind: 'card', name: 'Travel', user_id: 'usr_1', user_name: 'Dani', txn_id: null });
		expect(objectUsers(o).map((u) => u.id)).toEqual(['usr_1']);
	});

	test('transfers: the other org, but not when it is the same org', () => {
		const base = { id: 'xfr_1', amount_cents: 100, transaction: { id: 'txn_1' } };
		expect(objectRow({ ...base, source_organization: { id: 'org_b' } }, 'org_a', 'transfers').other_org_id).toBe('org_b');
		expect(objectRow({ ...base, source_organization: { id: 'org_a' } }, 'org_a', 'transfers').other_org_id).toBeNull();
		expect(objectRow(base, 'org_a', 'transfers').txn_id).toBe('txn_1');
	});

	test('recipient and sponsor names', () => {
		expect(objectRow({ id: 'ach_1', beneficiary: { name: 'Jenna' } }, 'org_a', 'ach_transfers').name).toBe('Jenna');
		expect(objectRow({ id: 'inv_1', sponsor: { id: 'spr_1', name: 'Acme' } }, 'org_a', 'invoices').name).toBe('Acme');
	});
});

test('activityRow', () => {
	expect(
		activityRow({
			id: 'act_1',
			key: 'disbursement.create',
			created_at: '2026-12-06T05:06:12Z',
			organization: { id: 'org_a' },
			user: null,
			transaction: null
		})
	).toMatchObject({ id: 'act_1', org_id: 'org_a', user_id: null, txn_id: null });
});

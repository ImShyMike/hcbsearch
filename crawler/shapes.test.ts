import { beforeEach, describe, expect, test } from 'bun:test';
import { ShapeError, checkColumns, checkShape, endpointName, onShapeError } from './hcb';
import { activityShape, cardChargeShape, objectShape, orgShape, transactionShape } from './shapes';

const recorded: string[] = [];
beforeEach(() => {
	recorded.length = 0;
	onShapeError(async (where, message) => {
		recorded.push(`${where}: ${message}`);
	});
});

const org = { id: 'org_1', name: 'Ada Club', slug: 'ada-club', transparent: true, balances: { balance_cents: 500 } };
const txn = {
	id: 'txn_1',
	amount_cents: -494,
	memo: 'CORNER CAFE',
	date: '2026-11-29',
	type: 'card_charge',
	pending: false,
	organization: { id: 'org_1' },
	receipts: { count: 0, missing: true },
	card_charge: { id: 'cch_1', card: { id: 'crd_1' } },
	something_new: 'ignored'
};

describe('shapes', () => {
	test('take what HCB sends, extra fields included', () => {
		expect(orgShape.safeParse(org).success).toBe(true);
		expect(transactionShape.safeParse(txn).success).toBe(true);
		expect(activityShape.safeParse({ id: 'act_1', key: 'x.create', created_at: '2026-12-01T10:00:00Z', organization: org }).success).toBe(true);
		expect(objectShape('card').safeParse({ id: 'crd_1', object: 'card', owner: { id: 'usr_1' } }).success).toBe(true);
	});

	test('catch renamed, retyped or missing fields', () => {
		const { amount_cents, ...renamed } = txn;
		expect(transactionShape.safeParse({ ...renamed, amount: amount_cents }).success).toBe(false);
		expect(transactionShape.safeParse({ ...txn, amount_cents: '-4.94' }).success).toBe(false);
		expect(transactionShape.safeParse({ ...txn, card_charge: undefined }).success).toBe(false);
		expect(orgShape.safeParse({ ...org, slug: undefined }).success).toBe(false);
		expect(objectShape('card').safeParse({ id: 'crd_1', object: 'stripe_card' }).success).toBe(false);
		expect(cardChargeShape.safeParse({ amount_cents: -100, card: { id: 'crd_1' } }).success).toBe(false);
	});
});

describe('checkShape', () => {
	test('a few odd items are left out and recorded', async () => {
		const items = [txn, txn, { ...txn, id: 'txn_2', pending: 'no' }];
		expect(await checkShape('/x', items, transactionShape, true)).toHaveLength(2);
		expect(recorded).toEqual(['/x: left out txn_2: pending: Invalid input: expected boolean, received string']);
	});

	test('a list that is mostly off throws and stores nothing', async () => {
		const items = [{ ...txn, pending: 'no' }, { ...txn, pending: 'no' }, txn];
		expect(checkShape('/x', items, transactionShape, true)).rejects.toThrow(ShapeError);
		expect(checkShape('/x', { data: [] }, transactionShape, true)).rejects.toThrow('not a list');
	});

	test('one object that is off throws', async () => {
		expect(checkShape('/x', { amount_cents: 1 }, cardChargeShape, false)).rejects.toThrow(ShapeError);
	});
});

test('checkColumns', async () => {
	await checkColumns('/a.csv', 'ID,Name,Slug,Balance,Tags,Parent ID\norg_1,A,a,0,,org_2', ['ID', 'Parent ID', 'Tags']);
	expect(checkColumns('/a.csv', 'ID,Name,Parent\norg_1,A,org_2', ['ID', 'Parent ID'])).rejects.toThrow('missing columns Parent ID');
});

test('endpointName', () => {
	expect(endpointName('/organizations/org_abc123/transactions')).toBe('/organizations/:id/transactions');
	expect(endpointName('/card_charges/cch_x9?expand=transaction')).toBe('/card_charges/:id');
});

import { describe, expect, test } from 'bun:test';
import { activityRow, chargeState, directoryRow, exportRows, objectRow, objectUsers, parseCsv, subOrgLinks, transactionRow, type ApiTransaction } from './normalize';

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

describe('csv', () => {
	test('quotes, commas, doubled quotes and CRLF', () => {
		const rows = parseCsv('ID,Name,Parent ID\r\norg_a,"Hack Club, ""Mail"" Team",org_hq\r\norg_b,Plain,org_a\r\n');
		expect(rows).toEqual([
			{ ID: 'org_a', Name: 'Hack Club, "Mail" Team', 'Parent ID': 'org_hq' },
			{ ID: 'org_b', Name: 'Plain', 'Parent ID': 'org_a' }
		]);
	});

	test('subOrgLinks skips header-only and junk rows', () => {
		expect(subOrgLinks('ID,Name,Slug,Balance,Tags,Parent ID\n')).toEqual([]);
		expect(subOrgLinks('ID,Name,Slug,Balance,Tags,Parent ID\norg_a,A,a,1.00,"",org_hq\n,,,,,\norg_b,B,b,0.0,"Program, Budget",org_hq\n')).toEqual([
			{ id: 'org_a', parent_id: 'org_hq', tags: [] },
			{ id: 'org_b', parent_id: 'org_hq', tags: ['Program', 'Budget'] }
		]);
	});
});

test('directoryRow', () => {
	expect(
		directoryRow({
			id: 'org_a',
			description: '  ',
			location: { country_code: 'PT', country: 'Portugal', continent: 'Europe' },
			missions: ['education', { name: 'climate' }],
			climate: true,
			partners: {}
		})
	).toEqual({
		id: 'org_a',
		description: null,
		country_code: 'PT',
		country: 'Portugal',
		continent: 'Europe',
		missions: ['education', 'climate'],
		climate: true,
		partners: null
	});
});

test('exportRows', () => {
	const csv =
		'date,memo,amount_cents,amount,tags,comments,user_id,user_name,category_slug,category_label\n' +
		'2026-09-08,NZ Post,-525,-5.25,"","",usr_N4,Niko,shipping-postage,Shipping / postage\n' +
		'2026-09-07,"Grant, round 2",10000,100.00,"Events","","","",,\n';
	expect(exportRows(csv, 'org_a')).toEqual([
		{
			org_id: 'org_a',
			n: 0,
			date: '2026-09-08',
			memo: 'NZ Post',
			amount_cents: -525,
			tags: null,
			user_id: 'usr_N4',
			user_name: 'Niko',
			category_slug: 'shipping-postage',
			category_label: 'Shipping / postage'
		},
		{
			org_id: 'org_a',
			n: 1,
			date: '2026-09-07',
			memo: 'Grant, round 2',
			amount_cents: 10000,
			tags: 'Events',
			user_id: null,
			user_name: null,
			category_slug: null,
			category_label: null
		}
	]);
});

test('transactionRow times: the linked object, except invoices, which are sent before they are paid', () => {
	const txn = (type: string, linked: object) =>
		({ id: 'txn_1', amount_cents: 100, memo: 'x', date: '2026-12-01', type, pending: false, organization: { id: 'org_a' }, [type]: linked }) as unknown as ApiTransaction;
	expect(transactionRow(txn('transfer', { id: 'xfr_1', date: '2026-12-01T10:00:00Z' })).occurred_at).toBe('2026-12-01T10:00:00Z');
	expect(transactionRow(txn('invoice', { id: 'inv_1', date: '2026-11-20T10:00:00Z' })).occurred_at).toBeNull();
});

test('chargeState', () => {
	expect(chargeState({ amount_cents: -2399, transaction: { amount_cents: 0, pending: true } })).toBe('declined');
	expect(chargeState({ amount_cents: -1615, transaction: { amount_cents: -1615, pending: true } })).toBe('pending');
	expect(chargeState({ amount_cents: -290, transaction: { amount_cents: -290, pending: false } })).toBe('settled');
	expect(chargeState({ amount_cents: -290 })).toBeNull();
});

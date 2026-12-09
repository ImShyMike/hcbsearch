import { describe, expect, test } from 'bun:test';
import { TemplateError, cardGrantRows, cellText, decodeEntities, grantItemRows, parseMoney, paymentRows } from './html';

// Trimmed copies of HCB's markup, with made-up people.

const paymentsPage = `
<table>
  <thead><tr><th class="w-0"></th><th>Status</th><th>Date</th><th>To</th><th>For</th><th class="text-right">Amount</th></tr></thead>
  <tbody>
    <tr class="">
      <td class="transaction__icon"><span class="tooltipped" aria-label="Mailed check"><svg><path d="M1"></path></svg></span></td>
      <td><span class="ml0 badge bg-success">Deposited</span></td>
      <td><time datetime="2026-11-20T19:52:09Z" data-local="time">Nov 20, 2026</time></td>
      <td style="max-width: 15ch" class="overflow-hidden truncate" title="Ada &amp; Co.">Ada &amp; Co.</td>
      <td style="max-width: 25ch;" class="overflow-hidden truncate">Venue deposit</td>
      <td style="text-align: right;">$4,000.00</td>
    </tr>
    <tr class="">
      <td class="transaction__icon"><span class="tooltipped" aria-label="HCB transfer"></span></td>
      <td><span class="ml0 badge bg-success">Fulfilled</span></td>
      <td><time datetime="2026-12-05T17:23:07Z">Dec 5, 2026</time></td>
      <td style="max-width: 15ch" class="overflow-hidden truncate" title="Repaying"><strong><a href="/other-org">Other Org</a></strong></td>
      <td style="max-width: 25ch;" class="overflow-hidden truncate">Repaying</td>
      <td style="text-align: right;">-$448.01</td>
    </tr>
    <tr class="">
      <td class="transaction__icon"><span class="tooltipped" aria-label="Payment"></span></td>
      <td><span class="ml0 badge bg-success">Successful</span></td>
      <td><time datetime="2026-12-01T17:25:10Z">Dec 1, 2026</time></td>
      <td style="max-width: 15ch" class="overflow-hidden truncate" title="Code review"> Grace Hopper </td>
      <td style="max-width: 25ch;" class="overflow-hidden truncate"> Code review </td>
      <td style="text-align: right;"> $62.50 </td>
    </tr>
  </tbody>
</table>`;

const grantList = `
<turbo-frame id="card_grant_card_overview">
<table>
  <thead><tr><th>Status</th><th>Date</th><th>To</th><th>For</th><th>Amount</th><th class="text-right">Balance</th><th></th></tr></thead>
  <tbody>
    <tr>
      <td><span class="ml0 badge bg-success">Active</span></td>
      <td><time datetime="2026-12-03T02:29:01Z">Dec 3, 2026</time></td>
      <td><span class="mention"><img alt="A" src="https://gravatar.com/avatar/abc?s=48&amp;d=x" /><span class="mention__name">Ada</span></span></td>
      <td><a data-turbo-frame="_top" href="/grants/3OIn1m/spending">Grant to Ada</a></td>
      <td>$5.00</td>
      <td class="text-right">$1.25</td>
      <td><div data-controller="menu"><a href="/grants/3OIn1m">Card</a></div></td>
    </tr>
  </tbody>
</table>
</turbo-frame>`;

const spendingPage = `
<table>
  <thead><tr><th></th><th class="hidden sm:table-cell">Date</th><th>Memo</th><th class="text-right">Amount</th></tr></thead>
  <tbody>
<tr
  class="transaction transaction--negative "
>
  <td class="transaction__icon"><div class="tooltipped" aria-label="Card charge"></div></td>
  <td class="hidden sm:table-cell"><time datetime="2026-11-29T06:25:06Z">Nov 29, 2026</time></td>
  <td class="transaction__memo"><span title="CORNER CAF&#201;"><span data-custom-memo="false">CORNER CAFÉ</span></span>
    <div id="badges_ledger_item_1" class="contents">
  <span aria-label="0 receipts" class="list-badge tooltipped tooltipped--w b--warning warning ">0</span>
</div></td>
  <td class="nowrap"><span class="flex">-$4.94</span></td>
</tr>
<tr
  class="transaction transaction--negative "
>
  <td class="transaction__icon"><div class="tooltipped" aria-label="Card charge"></div></td>
  <td class="hidden sm:table-cell"><time datetime="2026-11-30T10:00:00Z">Nov 30, 2026</time></td>
  <td class="transaction__memo"><span class="badge bg-transparent border border-dashed border-muted m0 hidden sm:inline-flex bg-muted">Pending</span><span title="BOOKSHOP"><span data-custom-memo="false">BOOKSHOP</span></span>
    <div id="badges_ledger_item_2" class="contents">
  <span aria-label="2 comments" class="list-badge tooltipped tooltipped--w  ">2</span>
  <span aria-label="1 receipt" class="list-badge tooltipped tooltipped--w  ">1</span>
</div></td>
  <td class="nowrap"><span class="flex">-$12.00</span></td>
</tr>
<tr
  class="transaction transaction--positive "
>
  <td class="transaction__icon"><div class="tooltipped" aria-label="Card grant"></div></td>
  <td class="hidden sm:table-cell"><time datetime="2026-11-28T00:00:00Z">Nov 28, 2026</time></td>
  <td class="transaction__memo"><span title="Grant to Ada"><span data-custom-memo="false">Grant to Ada</span></span>
    <div id="badges_ledger_item_3" class="contents">
</div></td>
  <td class="nowrap"><span class="flex">$20.00</span></td>
</tr>
<tr
  class="transaction transaction--zero "
>
  <td class="transaction__icon"><div class="tooltipped tooltipped--e" aria-label="Card charge"></div></td>
  <td class="hidden sm:table-cell"><time datetime="2026-12-02T19:27:08Z">Dec  2, 2026</time></td>
  <td class="transaction__memo">
    <span class="badge badge m-0 pr-[6px] bg-error hidden sm:inline-flex ">Declined</span>
    <span title="Anthropic"><span data-custom-memo="false">Anthropic</span></span>
    <span class="badge badge m-0 pr-[6px] bg-error ">Declined</span>
    <div id="badges_ledger_item_4" class="contents">
</div></td>
  <td class="nowrap"><span class="flex items-center justify-end">$0.00</span></td>
</tr>
  </tbody>
</table>`;

test('decodeEntities and cellText', () => {
	expect(decodeEntities('a &amp; b &#39;c&#x27; &quot;d&quot; &nbsp;')).toBe(`a & b 'c' "d"  `);
	expect(cellText('<td> <b>Hi</b>\n  <svg><text>no</text></svg> there </td>')).toBe('Hi there');
});

test('parseMoney', () => {
	expect(parseMoney('$4,000.00')).toBe(400000);
	expect(parseMoney(' -$4.94 ')).toBe(-494);
	expect(parseMoney('free')).toBeNull();
});

describe('paymentRows', () => {
	test('reads each row', () => {
		expect(paymentRows(paymentsPage)).toEqual([
			{
				kind: 'check',
				status: 'Deposited',
				created_at: '2026-11-20T19:52:09Z',
				name: 'Ada & Co.',
				purpose: 'Venue deposit',
				amount_cents: 400000
			},
			{
				kind: 'hcb_transfer',
				status: 'Fulfilled',
				created_at: '2026-12-05T17:23:07Z',
				name: 'Other Org',
				purpose: 'Repaying',
				amount_cents: 44801
			},
			{
				kind: 'payment',
				status: 'Successful',
				created_at: '2026-12-01T17:25:10Z',
				name: 'Grace Hopper',
				purpose: 'Code review',
				amount_cents: 6250
			}
		]);
	});

	test('no table means no payments', () => {
		expect(paymentRows('<div class="blankslate">No transfers yet</div>')).toEqual([]);
	});

	test('changed headers throw', () => {
		expect(() => paymentRows(paymentsPage.replace('<th>For</th>', '<th>Memo</th>'))).toThrow(TemplateError);
	});

	test('an unknown kind throws', () => {
		expect(() => paymentRows(paymentsPage.replace('Mailed check', 'Carrier pigeon'))).toThrow(TemplateError);
	});
});

test('cardGrantRows', () => {
	expect(cardGrantRows(grantList)).toEqual([
		{
			id: '3OIn1m',
			status: 'Active',
			created_at: '2026-12-03T02:29:01Z',
			recipient: 'Ada',
			purpose: 'Grant to Ada',
			amount_cents: 500,
			balance_cents: 125,
			recipient_photo: 'https://gravatar.com/avatar/abc?s=48&d=x'
		}
	]);
	expect(() => cardGrantRows(grantList.replace('Balance</th>', 'Left</th>'))).toThrow(TemplateError);
});

test('grantItemRows', () => {
	const base = { receipt_count: 0, receipts_missing: false, comment_count: 0, status: null };
	expect(grantItemRows(spendingPage)).toEqual([
		{ at: '2026-11-29T06:25:06Z', kind: 'Card charge', memo: 'CORNER CAFÉ', amount_cents: -494, ...base, receipts_missing: true },
		{ at: '2026-11-30T10:00:00Z', kind: 'Card charge', memo: 'BOOKSHOP', amount_cents: -1200, ...base, receipt_count: 1, comment_count: 2, status: 'pending' },
		// No receipt badge: receipts are optional here.
		{ at: '2026-11-28T00:00:00Z', kind: 'Card grant', memo: 'Grant to Ada', amount_cents: 2000, ...base },
		{ at: '2026-12-02T19:27:08Z', kind: 'Card charge', memo: 'Anthropic', amount_cents: 0, ...base, status: 'declined' }
	]);
});

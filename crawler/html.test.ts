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
      <td><span class="mention"><img alt="A" src="x" /><span class="mention__name">Ada</span></span></td>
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
    <div class="list-badge">0</div></td>
  <td class="nowrap"><span class="flex">-$4.94</span></td>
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
				name: 'Repaying',
				purpose: 'Repaying',
				amount_cents: 44801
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
			balance_cents: 125
		}
	]);
	expect(() => cardGrantRows(grantList.replace('Balance</th>', 'Left</th>'))).toThrow(TemplateError);
});

test('grantItemRows', () => {
	expect(grantItemRows(spendingPage)).toEqual([
		{ at: '2026-11-29T06:25:06Z', kind: 'Card charge', memo: 'CORNER CAFÉ', amount_cents: -494 }
	]);
});

import { expect, test } from 'bun:test';
import { merchantKey, merchantName } from './merchant-name.ts';

test('processor codes, store numbers and phone numbers come off', () => {
	expect(merchantName('SQ *BLUE BOTTLE COFFEE')).toBe('BLUE BOTTLE COFFEE');
	expect(merchantName('TST* NOTHING BUNDT CAKES')).toBe('NOTHING BUNDT CAKES');
	expect(merchantName('SP FERRA COMPONENTS')).toBe('FERRA COMPONENTS');
	expect(merchantName('THE HOME DEPOT #6967')).toBe('The Home Depot');
	expect(merchantName('Chess.com 800-318-2827')).toBe('Chess.com');
	expect(merchantName('JIMMY JOHNS - 4455')).toBe('JIMMY JOHNS');
	expect(merchantName('canva* 04840-46937800')).toBe('canva');
});

test('spellings of one merchant share a key', () => {
	const key = merchantKey('REV Robotics');
	for (const s of ['BT =REVrobotics', 'REVROBOTICS', 'IN *REV ROBOTICS LLC', 'PAYPAL *REVROBOTICS']) expect(merchantKey(s)).toBe(key);
	expect(merchantKey('LOWES.COM')).toBe(merchantKey("Lowe's #1913"));
	expect(merchantKey('WWW.AMAZON.DE')).toBe(merchantKey('Amazon'));
	expect(merchantKey('BEST BUY')).toBe(merchantKey('Best Buy'));
});

test('different merchants stay apart', () => {
	expect(merchantKey('Amazon Pay')).not.toBe(merchantKey('Amazon'));
	expect(merchantKey('Uber Eats')).not.toBe(merchantKey('Uber'));
	expect(merchantKey('LIME*RIDE V4G4')).not.toBe(merchantKey('RIDE V4G4'));
});

test('a memo that is only a code keeps its text', () => {
	expect(merchantName('PAYPAL *')).toBe('PAYPAL *');
	expect(merchantName('')).toBeNull();
	expect(merchantName(null)).toBeNull();
});

test('a rewritten memo counts at the merchant it names after "from"', () => {
	expect(merchantName('🔧 Soldering Iron Kit from Amazon')).toBe('Amazon');
	expect(merchantName('Supplies from Costco for HQ offices')).toBe('Costco');
	expect(merchantName('Lyft ride from Shelburne to Burlington office')).toBe('Lyft ride from Shelburne to Burlington office');
});

test("Amazon's country sites and services", () => {
	for (const s of ['AMAZON.CO.JP', 'WWW.AMAZON.ES', 'IYZICO *AMAZON.COM.T', 'Amazon Prime']) expect(merchantKey(s)).toBe(merchantKey('Amazon'));
	expect(merchantName('pay.amazon.com')).toBe('Amazon Pay');
	expect(merchantName('AMAZONAWSESC')).toBe('AWS');
	expect(merchantKey('TST* MARINATION - AMAZON')).not.toBe(merchantKey('Amazon'));
});

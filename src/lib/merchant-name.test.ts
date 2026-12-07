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

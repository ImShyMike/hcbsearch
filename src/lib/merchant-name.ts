// Card transaction memos name the merchant the way the card network sent it, so one
// shop shows up under several spellings ("SQ *BLUE BOTTLE COFFEE", "COSTCO WHSE #0144").
// This cleans a memo into a merchant name, and gives the key that spellings of
// the same merchant share.

// Payment processors that put their own code before the shop's name.
const PROCESSOR = new RegExp(
	'^(?:' +
		[
			'SQ', 'TST', 'RAZ', 'ALP', 'ALIPAY', 'PP', 'PAYPAL', 'IN', 'PY', 'PYU', 'PAYU', 'PAY', 'CAS', 'PYN', 'FS', 'EB', 'HPY',
			'DPO', 'AWX', 'DRI', 'FAWRY', 'FAWRYPF', 'ESEW', 'SP', 'MOL', 'KASHIER', 'GEIDEAE', 'WEIXIN', 'EVERYPAY', 'RAP',
			'LEMSQZY', 'PADDLE', '2CO', 'IYZICO'
		].join('|') +
		') ?\\* ?|^BT ?= ?',
	'i'
);

// Shopify writes "SP " with no star.
const SHOPIFY = /^SP (?=\S{2})/;

// A memo someone rewrote, like HCB's suggested "🔧 Soldering iron kit from Amazon", names the merchant last.
// What follows the name ("for HQ offices", "in SF - Assemble") comes off. Trips ("from A to B") are left alone.
const FROM = /^.*\sfrom\s+(\S.*)$/i;
const FROM_TRIP = /\sto\s|->/i;
const FROM_AFTER = /\s(?:for|in|before|after|at)\s.*$|\s+-\s.*$/i;

function fromTail(s: string) {
	const tail = FROM.exec(s)?.[1];
	if (!tail || FROM_TRIP.test(tail)) return s;
	return tail.replace(FROM_AFTER, '').trim() || s;
}

// Names that mean the same merchant, after cleanup. The first is the one shown.
const ALIASES: string[][] = [
	['REV Robotics', 'rev robotics llc'],
	['FIRST', 'first for inspiration & r', 'for inspiration re'],
	['AndyMark', 'andymark inc', 'andy mark inc'],
	['West Coast Products', 'wcproducts', 'westcoast products'],
	['DigiKey', 'dkc digi-key corp', 'dkc*digi key corp'],
	['Amazon', 'amzn mktp us', 'amazon marketplace', 'amazon verify', 'amazon prime', 'amazon prime val', 'amazon sa', 'amazon ae', 'amazon ae seller', 'dl amazon retail', 'amazon turkey pe'],
	['Amazon Pay', 'pay.amazon'],
	['Anthropic', 'anthropic* claude sub', 'anthropic ireland'],
	['AWS', 'amazonawsesc', 'amazon web services', 'aws emea'],
	['Google Cloud', 'google cloud & domains'],
	['Google One', 'google google one', 'google*google one'],
	['YouTube', 'google youtube', 'google*youtube', 'google youtubepremium', 'google*youtubepremium'],
	['Steam', 'steam games', 'steamgames'],
	['Microsoft', 'microsoft*store'],
	['Uber', 'ubr* pending.uber.com', 'uber trip', 'uber*trip'],
	['Uber Eats', 'uber*eats', 'uber * eats pending', 'uber eats pending'],
	['The Home Depot', 'homedepot'],
	["Lowe's", 'lowes'],
	['Costco', 'costco whse', 'costco wholesale'],
	['Walmart', 'walmart store', 'wal-mart'],
	['Staples', 'staples'],
	['USPS', 'usps.com postal store', 'usps po'],
	['Michaels', 'michaels stores'],
	['Starbucks', 'starbucks store', 'starbucks coffee'],
	["Dunkin'", 'dunkin'],
	['Dollar General', 'dollar-general'],
	['7-Eleven', '7 eleven'],
	['Tim Hortons', 'tim hortons'],
	['Taco Bell', 'taco bell'],
	["Wendy's", 'wendys'],
	['Chick-fil-A', 'chick-fil-a'],
	["Domino's", 'dominos pizza'],
	['Meijer', 'meijer store'],
	['Shell', 'shell/shell'],
	['Newegg', 'newegg inc']
];

const strip = (s: string) =>
	s
		.toLowerCase()
		.replace(/^www\./, '')
		.replace(/(\.(com|co|net|org))?\.[a-z]{1,3}$/, '')
		.replace(/[\s.'’*-]+/g, '');

const ALIAS = new Map<string, string>();
for (const [name, ...spellings] of ALIASES) for (const s of [name, ...spellings]) ALIAS.set(strip(s), name);

/** The memo as a merchant name: no processor code, store number or phone number. */
export function merchantName(memo: string | null): string | null {
	if (!memo) return null;
	let s = memo.replace(/\s+/g, ' ').trim();
	s = fromTail(s);
	s = s.replace(PROCESSOR, '').replace(SHOPIFY, '');
	s = s.replace(/\s*#\s*\d+.*$/, '');
	s = s.replace(/\s+[\d-]{7,}$/, '').replace(/\s+\d{4,}$/, '');
	s = s.replace(/[\s*#-]+$/, '');
	if (!s) return memo.trim() || null;
	return ALIAS.get(strip(s)) ?? s;
}

/** The key that every spelling of one merchant shares. */
export function merchantKey(name: string | null): string | null {
	const n = merchantName(name);
	if (!n) return null;
	return strip(n) || n.toLowerCase();
}

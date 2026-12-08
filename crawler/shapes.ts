// What we expect HCB's API to send: only the fields the crawler reads, so a change HCB makes elsewhere
// passes, and one to a field we store shows up as an error instead of empty columns.
import { z } from 'zod';
import type { ApiActivity, ApiDirectoryOrg, ApiObject, ApiOrg, ApiTransaction } from './normalize';

// The schemas check a part of each object; the code reads them through the fuller types in normalize.ts.
const as = <T>(schema: z.ZodType) => schema as z.ZodType<T>;

const ref = (prefix: string) => z.string().startsWith(`${prefix}_`);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}/);
const time = z.string().regex(/^\d{4}-\d{2}-\d{2}T/);
const cents = z.number().int();

const user = z.looseObject({ id: ref('usr'), full_name: z.string().nullish(), photo: z.string().nullish() });

const org = z.looseObject({
	id: ref('org'),
	name: z.string(),
	slug: z.string().min(1),
	transparent: z.boolean().optional(),
	demo_mode: z.boolean().optional(),
	balances: z
		.looseObject({
			balance_cents: cents.optional(),
			fee_balance_cents: cents.optional(),
			incoming_balance_cents: cents.optional(),
			total_raised: cents.optional()
		})
		.optional(),
	users: z.array(user).optional()
});
export const orgShape = as<ApiOrg>(org);

// The linked object of these types carries the card, the other org, the donor or the payee.
const LINKED = ['card_charge', 'ach_transfer', 'wire_transfer', 'wise_transfer', 'donation', 'transfer', 'invoice'];

const transaction = z
	.looseObject({
		id: ref('txn'),
		amount_cents: cents,
		memo: z.string().nullable(),
		date: day.nullable(),
		type: z.string().nullable(),
		pending: z.boolean(),
		organization: z.looseObject({ id: ref('org') }),
		user: user.nullish(),
		receipts: z.looseObject({ count: cents, missing: z.boolean().optional() }).optional(),
		comments: z.looseObject({ count: cents }).optional(),
		tags: z.array(z.looseObject({ label: z.string() })).optional()
	})
	.check((ctx) => {
		const t = ctx.value;
		if (!t.type || !LINKED.includes(t.type)) return;
		const linked = t[t.type] as { id?: unknown } | null | undefined;
		if (typeof linked?.id !== 'string') ctx.issues.push({ code: 'custom', path: [t.type], message: 'missing its linked object', input: linked });
	});
export const transactionShape = as<ApiTransaction>(transaction);

const activity = z.looseObject({
	id: ref('act'),
	key: z.string().min(1),
	created_at: time,
	organization: org.nullish(),
	user: user.nullish(),
	transaction: z.looseObject({ id: ref('txn') }).nullish()
});
export const activityShape = as<ApiActivity>(activity);

const OBJECT_PREFIX: Record<string, string> = {
	card: 'crd',
	check: 'chk',
	ach_transfer: 'ach',
	wire_transfer: 'wir',
	wise_transfer: 'wse',
	donation: 'don',
	transfer: 'xfr',
	invoice: 'inv',
	check_deposit: 'cdp',
	reimbursed_expense: 'rep',
	hcb_fee: 'bfe'
};

/** A record from a per-org endpoint (cards, donations...), named by its kind. */
export const objectShape = (kind: string) =>
	as<ApiObject>(
		z.looseObject({
			id: OBJECT_PREFIX[kind] ? ref(OBJECT_PREFIX[kind]) : z.string(),
			object: z.literal(kind),
			transaction: z.looseObject({ id: ref('txn') }).nullish(),
			owner: user.nullish(),
			user: user.nullish()
		})
	);

/** /card_charges/:id?expand=transaction, read with the ledger engine. */
export const cardChargeShape = z.looseObject({
	amount_cents: cents,
	card: z.looseObject({ id: ref('crd') }),
	transaction: z.looseObject({ amount_cents: cents, pending: z.boolean() })
});

export const transferShape = z.looseObject({
	id: ref('xfr'),
	organization: z.looseObject({ id: ref('org') }).nullish(),
	source_organization: z.looseObject({ id: ref('org') }).nullish()
});

const directoryOrg = z.looseObject({
	id: ref('org'),
	description: z.string().nullish(),
	location: z.looseObject({ country_code: z.string().nullish(), country: z.string().nullish() }).nullish(),
	missions: z.array(z.unknown()).nullish()
});
export const directoryOrgShape = as<ApiDirectoryOrg>(directoryOrg);

/** The columns we read from an org's CSVs. */
export const CSV_COLUMNS = {
	sub_organizations: ['ID', 'Parent ID', 'Tags'],
	export: ['date', 'memo', 'amount_cents', 'tags', 'user_id', 'user_name', 'category_slug', 'category_label']
} as const;

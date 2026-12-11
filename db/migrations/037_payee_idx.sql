-- Payee pages look payments up by who got them.
create index if not exists transactions_payee_idx on transactions (lower(beneficiary))
	where type in ('ach_transfer', 'check', 'wire_transfer', 'wise_transfer', 'paypal_transfer');

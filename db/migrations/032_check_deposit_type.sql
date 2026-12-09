-- HCB's API sent check deposits without a type until hackclub/hcb#16331. New crawls store
-- 'check_deposit'; this fixes the rows stored before then, which were all check deposits.
update transactions
set type = 'check_deposit', raw = jsonb_set(raw, '{type}', '"check_deposit"')
where type is null and source = 'ledger';

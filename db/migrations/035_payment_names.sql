-- Payment rows were stored with their purpose as the recipient, and checks paired with them got that
-- purpose as their beneficiary. Those checks are cleared so the next read fills in the recipient.
update transactions t set beneficiary = null
from payments p
where p.txn_id = t.id and p.kind = 'payment' and t.type = 'check' and t.beneficiary = p.name;

-- Orgs with those rows, or with Wise payments that never paired (they're now paired by name), have
-- their payments page read again.
update orgs set payments_fetched_at = null
where id in (select org_id from payments where kind = 'payment' or (kind = 'wise' and txn_id is null));

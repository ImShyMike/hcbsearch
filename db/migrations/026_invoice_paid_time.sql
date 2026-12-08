-- Invoices took their time from when they were sent. Use when they were paid, from the activity feed.
update transactions set occurred_at = null, time_source = null
where type = 'invoice' and time_source in ('linked', 'activity');
update transactions t set occurred_at = a.at, time_source = 'activity'
from (
	select txn_id, min(created_at) as at from activities
	where key = 'invoice.paid' and txn_id is not null
	group by txn_id
) a
where a.txn_id = t.id and t.type = 'invoice';

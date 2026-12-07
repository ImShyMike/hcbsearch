-- How often each schedule runs and whether it's running now, for the status page's "next run".
alter table scheduler_state add column if not exists every_ms integer, add column if not exists started_at timestamptz;

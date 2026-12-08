-- Feed card charges that never settled, mostly declined charges retried over and over. They stay
-- stored but are left out like deleted rows. The worker works the flag out (see markNeverSettled).
alter table transactions add column if not exists never_settled boolean not null default false;

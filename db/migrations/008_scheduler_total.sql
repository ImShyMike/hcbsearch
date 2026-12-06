-- The size of whatever a schedule walks (the activity feed's x-total), for progress bars.
alter table scheduler_state add column total integer;

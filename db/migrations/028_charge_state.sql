-- What HCB said about a feed card charge when its card was looked up: declined (it never settled),
-- settled, or pending. Null until looked up.
alter table transactions add column charge_state text;

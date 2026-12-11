-- Merchant logos from Hack Club's yellow_pages, kept up to date by the worker. keys are the merchant keys
-- (merchantKey of a name) each icon fits.
create table if not exists merchant_icons (
	file text primary key,
	svg text not null,
	keys text[] not null
);

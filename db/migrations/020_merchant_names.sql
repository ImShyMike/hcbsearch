-- A card swipe's memo cleaned into a merchant name, and the key that spellings of one merchant share.
-- Filled in by the crawler (crawler/store.ts refreshMerchantNames), which also fills existing rows.
alter table transactions add column if not exists merchant text, add column if not exists merchant_key text;
create index if not exists transactions_merchant_key_idx on transactions (merchant_key) where type = 'card_charge';

-- merchant: and the merchant pages match card swipes on their memo, ignoring case.
create index if not exists transactions_merchant_idx on transactions (lower(memo)) where type = 'card_charge';

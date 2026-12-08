-- Feed swipes still pending, which card lookups ask HCB about again.
create index transactions_pending_feed_idx on transactions (date) where source = 'feed' and type = 'card_charge' and pending;

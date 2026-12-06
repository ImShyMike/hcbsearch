-- The recipient's avatar from the card grant list. Every user's photo URL is
-- unique, so it names the recipient's user. '' when the list showed no avatar.
alter table card_grants add column recipient_photo text;
create index users_photo_path_idx on users (split_part(photo, '?', 1));

-- Cards that belong to card grants, worked out from the recipient's cards in
-- the grant's org (rebuilt each card-grants round). grant_id is null when the
-- person had several grants open when the card was issued, so it's a grant
-- card but not clear whose. For display only: swipes join a grant through
-- card_grants.card_id, which comes from card lookups.
create table grant_cards (
	card_id text primary key,
	org_id text not null,
	grant_id text
);
create index grant_cards_grant_idx on grant_cards (grant_id) where grant_id is not null;

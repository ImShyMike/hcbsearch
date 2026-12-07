-- The image route (src/routes/img) only serves HCB images that are an organization's logo or a person's photo.
create index if not exists orgs_logo_idx on orgs using hash (logo);
create index if not exists users_photo_idx on users using hash (photo);
create index if not exists card_grants_recipient_photo_idx on card_grants using hash (recipient_photo);

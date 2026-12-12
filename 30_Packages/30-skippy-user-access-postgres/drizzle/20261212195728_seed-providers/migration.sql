-- Where an account or event comes from. The ids are fixed, so code and data agree.
INSERT INTO "user"."providers" ("id", "code", "name") VALUES
  (1, 'local', 'This app'),
  (2, 'google', 'Google Calendar'),
  (3, 'apple', 'iCloud Calendar')
ON CONFLICT ("id") DO UPDATE SET "code" = EXCLUDED."code", "name" = EXCLUDED."name";

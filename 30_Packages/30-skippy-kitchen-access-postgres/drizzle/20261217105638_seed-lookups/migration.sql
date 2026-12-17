-- The lookups' rows. The ids are fixed, so code and data agree.
INSERT INTO "kitchen"."item_states" ("id", "code") VALUES
  (1, 'to_get'),
  (2, 'in_cart'),
  (3, 'bought')
ON CONFLICT ("id") DO UPDATE SET "code" = EXCLUDED."code";
--> statement-breakpoint
INSERT INTO "kitchen"."thumbs" ("id", "code") VALUES
  (1, 'up'),
  (2, 'down')
ON CONFLICT ("id") DO UPDATE SET "code" = EXCLUDED."code";

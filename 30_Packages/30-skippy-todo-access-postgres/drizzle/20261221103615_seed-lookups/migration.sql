-- The lookups' rows. The ids are fixed, so code and data agree.
INSERT INTO "todo"."holds" ("id", "code") VALUES
  (1, 'own'),
  (2, 'assigned'),
  (3, 'open')
ON CONFLICT ("id") DO UPDATE SET "code" = EXCLUDED."code";
--> statement-breakpoint
INSERT INTO "todo"."todo_states" ("id", "code") VALUES
  (1, 'open'),
  (2, 'waiting'),
  (3, 'done'),
  (4, 'missed')
ON CONFLICT ("id") DO UPDATE SET "code" = EXCLUDED."code";
--> statement-breakpoint
INSERT INTO "todo"."repeat_kinds" ("id", "code") VALUES
  (1, 'weekdays'),
  (2, 'weeks'),
  (3, 'monthly'),
  (4, 'yearly'),
  (5, 'after_done')
ON CONFLICT ("id") DO UPDATE SET "code" = EXCLUDED."code";
--> statement-breakpoint
INSERT INTO "todo"."entry_kinds" ("id", "code") VALUES
  (1, 'reward'),
  (2, 'payment'),
  (3, 'adjustment')
ON CONFLICT ("id") DO UPDATE SET "code" = EXCLUDED."code";

ALTER TABLE "user"."members" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "user"."members" ADD COLUMN "entra_object_id" text;--> statement-breakpoint
ALTER TABLE "user"."members" ADD COLUMN "role" text DEFAULT 'member' NOT NULL;--> statement-breakpoint
-- Existing members get the palette's colors in turn; new members are always given one.
ALTER TABLE "user"."members" ADD COLUMN "color" text;--> statement-breakpoint
UPDATE "user"."members" AS m SET "color" = (ARRAY['tomato','orange','amber','lime','green','teal','sky','blue','indigo','violet','pink','slate'])[((n.rn - 1) % 12) + 1]
FROM (SELECT "id", row_number() OVER (ORDER BY "id") AS rn FROM "user"."members") AS n WHERE n."id" = m."id";--> statement-breakpoint
ALTER TABLE "user"."members" ALTER COLUMN "color" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user"."members" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "user"."members" ADD COLUMN "invited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user"."members" ADD COLUMN "signed_in_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user"."members" ADD CONSTRAINT "members_entra_object_id_key" UNIQUE("entra_object_id");--> statement-breakpoint
CREATE UNIQUE INDEX "members_active_email" ON "user"."members" (lower("email")) WHERE "status" = 'active';
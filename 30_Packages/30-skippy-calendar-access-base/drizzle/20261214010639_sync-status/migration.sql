ALTER TABLE "calendar"."sync_schedules" ADD COLUMN "last_landed" integer;--> statement-breakpoint
ALTER TABLE "calendar"."sync_schedules" ADD COLUMN "last_upserted" integer;--> statement-breakpoint
ALTER TABLE "calendar"."sync_schedules" ADD COLUMN "last_removed" integer;--> statement-breakpoint
ALTER TABLE "calendar"."sync_schedules" ADD COLUMN "last_failed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "calendar"."sync_schedules" ADD COLUMN "last_failure" text;
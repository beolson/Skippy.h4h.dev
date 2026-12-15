ALTER TABLE "calendar"."landing_batches" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar"."landing_batches" ADD COLUMN "created_by" bigint;--> statement-breakpoint
ALTER TABLE "calendar"."landing_batches" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar"."landing_batches" ADD COLUMN "updated_by" bigint;--> statement-breakpoint
ALTER TABLE "calendar"."landing_events" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar"."landing_events" ADD COLUMN "created_by" bigint;--> statement-breakpoint
ALTER TABLE "calendar"."landing_events" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar"."landing_events" ADD COLUMN "updated_by" bigint;--> statement-breakpoint
ALTER TABLE "calendar"."landing_batches" ADD CONSTRAINT "landing_batches_created_by_members_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "calendar"."landing_batches" ADD CONSTRAINT "landing_batches_updated_by_members_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "calendar"."landing_events" ADD CONSTRAINT "landing_events_created_by_members_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "calendar"."landing_events" ADD CONSTRAINT "landing_events_updated_by_members_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"."members"("id");
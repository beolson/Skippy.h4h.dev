-- Quantities were free wording: each keeps its leading number, such as 2 from "2 cups", or none.
CREATE TABLE "kitchen"."units" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kitchen"."units_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" bigint
);
--> statement-breakpoint
ALTER TABLE "kitchen"."recipe_ingredients" ADD COLUMN "unit_id" bigint;--> statement-breakpoint
ALTER TABLE "kitchen"."recipe_ingredients" ALTER COLUMN "quantity" SET DATA TYPE numeric USING substring("quantity" from '^\s*([0-9]+(?:\.[0-9]+)?)')::numeric;--> statement-breakpoint
ALTER TABLE "kitchen"."recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_unit_id_units_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "kitchen"."units"("id");--> statement-breakpoint
ALTER TABLE "kitchen"."units" ADD CONSTRAINT "units_created_by_members_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"."members"("id");--> statement-breakpoint
ALTER TABLE "kitchen"."units" ADD CONSTRAINT "units_updated_by_members_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"."members"("id");
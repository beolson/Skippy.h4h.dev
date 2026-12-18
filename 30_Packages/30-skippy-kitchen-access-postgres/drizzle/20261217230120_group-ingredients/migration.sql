ALTER TABLE "kitchen"."recipe_ingredients" ADD COLUMN "section" integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE "kitchen"."recipe_ingredients" DROP CONSTRAINT "recipe_ingredients_pkey";--> statement-breakpoint
ALTER TABLE "kitchen"."recipe_ingredients" ADD PRIMARY KEY ("recipe_id","section","position");--> statement-breakpoint
-- Ingredients stored so far go in each recipe's first part; a recipe without one gets an unnamed one.
INSERT INTO "kitchen"."recipe_sections" ("recipe_id", "position", "name")
SELECT DISTINCT "recipe_id", 0, NULL::text FROM "kitchen"."recipe_ingredients"
ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "kitchen"."recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_section" FOREIGN KEY ("recipe_id","section") REFERENCES "kitchen"."recipe_sections"("recipe_id","position");
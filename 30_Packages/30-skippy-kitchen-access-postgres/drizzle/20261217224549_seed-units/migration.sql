-- The common units to start with (FR-42); managers add more. A unit already added is left alone.
INSERT INTO "kitchen"."units" ("name") VALUES
  ('tsp'),
  ('tbsp'),
  ('cup'),
  ('fl oz'),
  ('pint'),
  ('quart'),
  ('ml'),
  ('l'),
  ('oz'),
  ('lb'),
  ('g'),
  ('kg'),
  ('pinch'),
  ('clove'),
  ('can'),
  ('package'),
  ('slice'),
  ('bunch')
ON CONFLICT ("name") DO NOTHING;

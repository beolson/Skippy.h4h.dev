import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";
import { analyze } from "../src/analyze/index";

const root = fileURLToPath(new URL("./__fixtures__/schema", import.meta.url));

test("reads columns, both table forms and foreign keys", () => {
  const { schema, diagnostics } = analyze({ root });
  expect(diagnostics).toEqual([]);
  expect(schema.tables.map((table) => table.id)).toEqual([
    "fixture-schema/authors",
    "fixture-schema/posts",
  ]);
  const [authors, posts] = schema.tables;
  expect(authors?.columns).toEqual([
    {
      name: "id",
      property: "id",
      type: "uuid",
      notNull: true,
      primaryKey: true,
      unique: false,
      hasDefault: true,
      fingerprint: expect.any(String),
    },
    {
      name: "email",
      property: "email",
      type: "text",
      notNull: true,
      primaryKey: false,
      unique: true,
      hasDefault: false,
      fingerprint: expect.any(String),
    },
    {
      name: "display_name",
      property: "name",
      type: "text",
      notNull: false,
      primaryKey: false,
      unique: false,
      hasDefault: false,
      fingerprint: expect.any(String),
    },
  ]);
  expect(posts?.columns.map((column) => column.name)).toEqual([
    "id",
    "author_id",
    "state",
    "views",
    "created_at",
  ]);
  expect(posts?.columns[0]).toMatchObject({ type: "integer", primaryKey: true });
  expect(posts?.columns[1]).toMatchObject({
    notNull: true,
    references: { table: "fixture-schema/authors", column: "id" },
  });
  expect(posts?.columns[2]?.enumValues).toEqual(["draft", "published"]);
  expect(posts?.columns[3]).toMatchObject({ hasDefault: true });
});

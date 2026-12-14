import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";
import { analyze } from "../src/analyze/index";
import {
  auditRule,
  checkServiceModules,
  exportsRule,
  foreignKeyRule,
  keyRule,
  moduleRule,
  schemaRule,
} from "../src/analyze/rules";
import type { Service } from "../src/model";
import { serviceNaming } from "../src/naming";

const root = fileURLToPath(new URL("./__fixtures__/exports", import.meta.url));

test("a service package exports only contracts, their types and implementations", () => {
  const { diagnostics, services } = analyze({ root });
  expect(services.map((service) => service.className)).toEqual(["GreetingEngine"]);
  expect(services[0]?.operations[0]?.references.map((each) => each.name)).toEqual([
    "Greeting",
    "GreetingError",
  ]);
  const broken = diagnostics.filter((each) => each.rule === exportsRule);
  expect(broken.map((each) => each.message.split(",")[0])).toEqual([
    'fixture-greeting-engine exports "./helpers": a service package exports only its entry (".")',
    "fixture-greeting-engine exports limit",
    "fixture-greeting-engine exports shout",
    "fixture-greeting-engine exports whisper",
  ]);
});

test("a ResourceAccess keeps its tables in one schema, named after it", () => {
  const { diagnostics, schema } = analyze({
    root: fileURLToPath(new URL("./__fixtures__/schema-rule", import.meta.url)),
  });
  // The reference to person.people is not a table of NoteAccess's package; its key leads to the
  // real one.
  expect(schema.tables.map((table) => `${table.schema}.${table.name}`)).toEqual([
    "loose.strays",
    "person.people",
    "public.drafts",
    "note.notes",
    "other.tags",
  ]);
  const notes = schema.tables.find((table) => table.name === "notes");
  expect(notes?.columns.find((column) => column.name === "author_id")?.references).toEqual({
    table: "fixture-person-access/people",
    column: "id",
  });
  const broken = diagnostics.filter((each) => each.rule === schemaRule);
  expect(broken.map((each) => each.message)).toEqual([
    "fixture-loose-tables: table strays is not in a ResourceAccess package. A table belongs to the ResourceAccess that owns it.",
    'fixture-schema-rule: table drafts is in the public schema. NoteAccess keeps its tables in its own schema: pgSchema("note").table(…)',
    'fixture-schema-rule: table tags is in schema "other", but NoteAccess keeps its tables in "note"',
  ]);
});

test("tables have identity keys, audit columns and foreign keys", () => {
  const { diagnostics } = analyze({
    root: fileURLToPath(new URL("./__fixtures__/table-rules", import.meta.url)),
  });
  const rules = new Set([keyRule, auditRule, foreignKeyRule]);
  expect(
    diagnostics
      .filter((each) => each.rule && rules.has(each.rule))
      .map((each) => `${each.rule}: ${each.message.split(":")[0]}`),
  ).toEqual([
    "table-key: shop.carts.id",
    "table-audit: shop.notes",
    "table-foreign-key: shop.notes.created_by",
    "table-key: shop.orders.id",
    "table-foreign-key: shop.orders.person_id",
    "table-key: shop.tags.name",
  ]);
});

test("a contract package declares one service, or one manager module's services", () => {
  const declared = (
    className: string,
    kind: Service["kind"],
    packageName: string,
    id: string,
  ): Omit<Service, "implementations"> => ({
    id: `${packageName}/${id}`,
    ...serviceNaming(`${packageName}/${id}`, kind),
    className,
    kind,
    package: packageName,
    file: "contract.ts",
    line: 1,
    operations: [],
    fingerprint: "",
  });
  const rules = (services: ReadonlyArray<Omit<Service, "implementations">>) =>
    checkServiceModules(services).map((each) => `${each.rule}: ${each.message}`);

  // A module's services, together in its package; a module of one service, named after it.
  expect(
    rules([
      declared("AccountManagerMembers", "manager", "account", "account-manager/members"),
      declared("AccountManagerLinks", "manager", "account", "account-manager/links"),
      declared("StartupManager", "manager", "startup", "startup-manager"),
    ]),
  ).toEqual([]);
  expect(
    rules([
      declared("PricingEngine", "engine", "pricing", "pricing-engine"),
      declared("RoundingEngine", "engine", "pricing", "rounding-engine"),
    ]),
  ).toHaveLength(2);
  expect(
    rules([
      declared("AccountManagerMembers", "manager", "mixed", "account-manager/members"),
      declared("CalendarManagerEvents", "manager", "mixed", "calendar-manager/events"),
    ]),
  ).toEqual([
    `${moduleRule}: mixed declares services of the modules account-manager, calendar-manager: a contract package holds one manager module`,
  ]);
  expect(
    rules([
      declared("AccountManager", "manager", "account", "account-manager"),
      declared("AccountManagerLinks", "manager", "account", "account-manager/links"),
    ]),
  ).toEqual([
    `${moduleRule}: AccountManager is named after its module, account-manager, which has other services: name each service of a module, as in "account-manager/members"`,
  ]);
});

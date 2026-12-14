import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { changesBetween } from "../src/compare";
import { applyDesign } from "../src/design/apply";
import { Designs } from "../src/design/designs";
import { type Design, parseDesign } from "../src/design/format";
import type { Service, SystemMap, Table } from "../src/model";

const at = { file: "x.ts", line: 1 };
const file = "designs/x.design.json";

const service = (name: string, overrides: Partial<Service> = {}): Service => ({
  id: `pkg-${name}/${name}`,
  name,
  className: name.replace(/(^|-)([a-z])/g, (_, __, letter: string) => letter.toUpperCase()),
  kind: "engine",
  package: `pkg-${name}`,
  ...at,
  fingerprint: `${name}-contract`,
  operations: [
    {
      name: "run",
      signature: "run(): Effect.Effect<void>",
      references: [],
      fingerprint: "sig",
      ...at,
    },
  ],
  implementations: [
    {
      name: `${name}Live`,
      package: `pkg-${name}`,
      ...at,
      style: "succeed",
      dependencies: [],
      fingerprint: `${name}-live`,
      operations: [{ name: "run", steps: [], fingerprint: "body" }],
    },
  ],
  ...overrides,
});

const messages: Table = {
  id: "pkg-db/messages",
  name: "messages",
  variable: "messages",
  dialect: "pg",
  schema: "db",
  package: "pkg-db",
  ...at,
  columns: [
    {
      name: "id",
      property: "id",
      type: "text",
      notNull: true,
      primaryKey: true,
      unique: false,
      hasDefault: false,
      fingerprint: "id",
    },
    {
      name: "text",
      property: "text",
      type: "text",
      notNull: true,
      primaryKey: false,
      unique: false,
      hasDefault: false,
      fingerprint: "text",
    },
  ],
  fingerprint: "messages",
};

const manager = service("welcome-manager", {
  kind: "manager",
  implementations: [
    {
      name: "WelcomeManagerLive",
      package: "pkg-welcome-manager",
      ...at,
      style: "layer",
      dependencies: ["pkg-format/format"],
      fingerprint: "wm-live",
      operations: [
        {
          name: "run",
          steps: [{ type: "call", service: "pkg-format/format", operation: "run", ...at }],
          fingerprint: "wm-body",
        },
      ],
    },
  ],
});

const map: SystemMap = {
  schemaVersion: 5,
  generatedAt: "",
  root: "/",
  clients: [],
  services: [manager, service("format")],
  jobs: [],
  schema: { tables: [messages] },
  types: [
    {
      id: "types.ts#Welcome",
      name: "Welcome",
      package: "pkg-welcome-manager",
      ...at,
      declarations: [{ ...at, source: "export interface Welcome { readonly text: string }" }],
      references: [],
      fingerprint: "welcome",
    },
  ],
  diagnostics: [],
};

const design = (rest: Partial<Design>): Design => ({ designVersion: 1, title: "t", ...rest });
const changes = (rest: Partial<Design>) => {
  const applied = applyDesign(map, design(rest), file);
  return { ...applied, changes: changesBetween(map, applied.map) };
};

test("an empty design changes nothing", () => {
  expect(changes({})).toMatchObject({ changes: {}, problems: [] });
});

test("restating what the code has changes nothing", () => {
  const result = changes({
    services: [
      {
        id: "pkg-welcome-manager/welcome-manager",
        operations: [
          { name: "run", signature: "run():   Effect.Effect<void>;", calls: ["format#run"] },
        ],
      },
    ],
    tables: [{ id: "pkg-db/messages", columns: [{ name: "text", type: "text", notNull: true }] }],
    types: [
      {
        name: "Welcome",
        package: "pkg-welcome-manager",
        source: "export interface Welcome {\n  readonly text: string\n}",
      },
    ],
  });
  expect(result.problems).toEqual([]);
  expect(result.changes).toEqual({});
});

test("a new service, its operation and its calls are added", () => {
  const result = changes({
    services: [
      {
        className: "ReceiptEngine",
        kind: "engine",
        package: "pkg-receipt",
        operations: [
          {
            name: "issue",
            signature: "issue(welcome: Welcome): Effect.Effect<string>",
            calls: ["table:messages"],
          },
        ],
      },
      {
        id: "pkg-welcome-manager/welcome-manager",
        operations: [{ name: "run", calls: ["format#run", "receipt-engine#issue"] }],
      },
    ],
  });
  expect(result.problems).toEqual([]);
  expect(result.changes).toMatchObject({
    "pkg-receipt/receipt-engine": "added",
    "pkg-receipt/receipt-engine#issue": "added",
    "pkg-welcome-manager/welcome-manager": "changed",
    "pkg-welcome-manager/welcome-manager@WelcomeManagerLive#run": "changed",
  });
  // The contract's signature did not change, only its calls.
  expect(result.changes["pkg-welcome-manager/welcome-manager#run"]).toBeUndefined();
  const receipt = result.map.services.find((each) => each.className === "ReceiptEngine");
  expect(receipt?.operations[0]?.references).toEqual([
    { name: "Welcome", type: "types.ts#Welcome" },
  ]);
  expect(receipt?.implementations[0]?.operations[0]?.steps).toMatchObject([
    { type: "resource", table: "pkg-db/messages" },
  ]);
  const steps = result.map.services[0]?.implementations[0]?.operations[0]?.steps;
  expect(steps?.map((step) => (step.type === "call" ? step.service : ""))).toEqual([
    "pkg-format/format",
    "pkg-receipt/receipt-engine",
  ]);
});

test("a changed signature, a removed operation and removed columns", () => {
  const result = changes({
    services: [
      {
        id: "pkg-format/format",
        operations: [{ name: "run", signature: "run(text: string): Effect.Effect<string>" }],
      },
      { id: "pkg-welcome-manager/welcome-manager", operations: [{ name: "run", remove: true }] },
    ],
    tables: [
      {
        id: "pkg-db/messages",
        columns: [
          { name: "text", remove: true },
          { name: "sent_at", type: "timestamp" },
        ],
      },
    ],
  });
  expect(result.problems).toEqual([]);
  expect(result.changes).toMatchObject({
    "pkg-format/format#run": "changed",
    "pkg-welcome-manager/welcome-manager#run": "removed",
    "pkg-db/messages": "changed",
    "pkg-db/messages.text": "removed",
    "pkg-db/messages.sent_at": "added",
  });
  const sentAt = result.map.schema.tables[0]?.columns.find((each) => each.name === "sent_at");
  expect(sentAt).toMatchObject({ property: "sentAt", type: "timestamp", notNull: false });
});

test("a changed foreign key changes its column", () => {
  const result = changes({
    tables: [
      {
        id: "pkg-db/messages",
        columns: [{ name: "text", references: { table: "messages", column: "id" } }],
      },
    ],
  });
  expect(result.problems).toEqual([]);
  expect(result.changes).toEqual({
    "pkg-db/messages": "changed",
    "pkg-db/messages.text": "changed",
  });
  expect(result.map.schema.tables[0]?.columns[1]?.references).toEqual({
    table: "pkg-db/messages",
    column: "id",
  });
});

test("a table's schema: given for a new table, changed on an existing one", () => {
  const result = changes({
    tables: [
      { package: "pkg-db", name: "drafts", schema: "db", columns: [{ name: "id", type: "text" }] },
      { package: "pkg-db", name: "loose", columns: [{ name: "id", type: "text" }] },
    ],
  });
  expect(result.problems).toEqual([]);
  const schemas = Object.fromEntries(result.map.schema.tables.map((t) => [t.name, t.schema]));
  expect(schemas).toEqual({ messages: "db", drafts: "db", loose: "public" });

  expect(changes({ tables: [{ id: "pkg-db/messages", schema: "db" }] }).changes).toEqual({});
  const moved = changes({ tables: [{ id: "pkg-db/messages", schema: "archive" }] });
  expect(moved.changes).toEqual({ "pkg-db/messages": "changed" });
  expect(moved.map.schema.tables[0]?.schema).toBe("archive");
});

test("restating a foreign key by the table's name changes nothing", () => {
  const withKey: SystemMap = {
    ...map,
    schema: {
      tables: [
        {
          ...messages,
          columns: [
            ...messages.columns,
            {
              name: "reply_to",
              property: "replyTo",
              type: "text",
              notNull: false,
              primaryKey: false,
              unique: false,
              hasDefault: false,
              references: { table: "pkg-db/messages", column: "id" },
              fingerprint: "reply",
            },
          ],
        },
      ],
    },
  };
  const applied = applyDesign(
    withKey,
    design({
      tables: [
        {
          id: "pkg-db/messages",
          columns: [{ name: "reply_to", references: { table: "messages", column: "id" } }],
        },
      ],
    }),
    file,
  );
  expect(changesBetween(withKey, applied.map)).toEqual({});
});

test("removing a service drops the calls to it, with a warning", () => {
  const result = changes({ services: [{ id: "pkg-format/format", remove: true }] });
  expect(result.changes).toMatchObject({
    "pkg-format/format": "removed",
    "pkg-welcome-manager/welcome-manager@WelcomeManagerLive#run": "changed",
  });
  expect(result.problems).toMatchObject([{ level: "warning" }]);
});

test("mistakes are problems, not exceptions", () => {
  const result = changes({
    services: [
      {
        id: "pkg-welcome-manager/welcome-manager",
        operations: [{ name: "run", calls: ["format#nope", "ghost"] }],
      },
      { id: "pkg-ghost/ghost", remove: true },
      { className: "Half" },
    ],
    tables: [{ id: "pkg-db/messages", columns: [{ name: "new_one" }] }],
  });
  expect(result.problems.map((each) => each.message)).toEqual([
    "Column messages.new_one: a new column needs its type.",
    "Service pkg-ghost/ghost: there is no such service to remove.",
    "Service Half: give its id, or its package and className.",
    "WelcomeManager.run calls Format.nope, which is not one of its operations.",
    "WelcomeManager.run calls ghost, which is not a service (or the name is ambiguous: use its id).",
  ]);
});

test("a design file is checked against the format", () => {
  expect(parseDesign('{"designVersion": 1, "title": "x"}')).toEqual({
    design: { designVersion: 1, title: "x" },
  });
  expect(parseDesign("{")).toMatchObject({ error: expect.stringContaining("Not JSON") });
  const typo = parseDesign('{"designVersion": 1, "title": "x", "service": []}');
  expect(typo).toMatchObject({ error: expect.stringContaining("service") });
});

test("designs are found in feature folders as well as the top folder", () => {
  const root = mkdtempSync(join(tmpdir(), "system-map-designs-"));
  try {
    const folder = join(root, "designs");
    mkdirSync(join(folder, "calendar"), { recursive: true });
    mkdirSync(join(folder, "empty"));
    const write = (path: string, title: string) =>
      writeFileSync(join(folder, path), JSON.stringify({ designVersion: 1, title }));
    write("calendar/calendar.design.json", "Calendar");
    write("old.design.json", "Old");
    writeFileSync(join(folder, "calendar", "FunctionalRequirements.md"), "# Calendar");
    const designs = new Designs(root, folder, () => {
      throw new Error("not compared");
    });
    expect(
      designs
        .list()
        .map((each) => [each.file, each.title])
        .sort(),
    ).toEqual([
      ["designs/calendar/calendar.design.json", "Calendar"],
      ["designs/old.design.json", "Old"],
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

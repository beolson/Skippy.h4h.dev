import { expect, test } from "vite-plus/test";
import { compare } from "../src/compare";
import type { Commit, Service, SystemMap } from "../src/model";

const commit: Commit = {
  sha: "a".repeat(40),
  short: "aaaaaaa",
  subject: "base",
  author: "",
  date: "",
};
const at = { file: "x.ts", line: 1 };

const service = (id: string, overrides: Partial<Service> = {}): Service => ({
  id,
  name: id,
  className: id,
  kind: "engine",
  package: id,
  ...at,
  fingerprint: `${id}-contract`,
  operations: [
    { name: "run", signature: "run(): void", references: [], fingerprint: "sig", ...at },
  ],
  implementations: [
    {
      name: `${id}Live`,
      package: id,
      ...at,
      style: "succeed",
      dependencies: [],
      fingerprint: `${id}-live`,
      operations: [{ name: "run", steps: [], fingerprint: "body" }],
    },
  ],
  ...overrides,
});

const map = (services: ReadonlyArray<Service>): SystemMap => ({
  schemaVersion: 3,
  generatedAt: "",
  root: "/",
  clients: [],
  services,
  jobs: [],
  schema: { tables: [] },
  types: [],
  diagnostics: [],
});

test("an identical map has no changes", () => {
  const same = map([service("a")]);
  expect(compare({ commit, map: same }, same, []).changes).toEqual({});
});

test("finds services added and removed", () => {
  const { changes } = compare({ commit, map: map([service("a")]) }, map([service("b")]), []);
  expect(changes).toMatchObject({ a: "removed", b: "added", "a#run": "removed", "b#run": "added" });
});

test("a change inside an operation's code marks the operation, implementation and service", () => {
  const before = service("a");
  const after = service("a", {
    implementations: [
      {
        ...(before.implementations[0] as Service["implementations"][number]),
        operations: [{ name: "run", steps: [], fingerprint: "edited body" }],
      },
    ],
  });
  expect(compare({ commit, map: map([before]) }, map([after]), []).changes).toEqual({
    a: "changed",
    "a#run": "changed",
    "a@aLive": "changed",
  });
});

test("a new call is a change even where the code moved without other edits", () => {
  const before = service("a");
  const step = { type: "call", service: "b", operation: "run", ...at } as const;
  const after = service("a", {
    implementations: [
      {
        ...(before.implementations[0] as Service["implementations"][number]),
        operations: [{ name: "run", steps: [step], fingerprint: "body" }],
      },
    ],
  });
  expect(compare({ commit, map: map([before]) }, map([after]), []).changes["a#run"]).toBe(
    "changed",
  );
  // Moving the same call to another line is not.
  const moved = service("a", {
    implementations: [
      {
        ...(after.implementations[0] as Service["implementations"][number]),
        operations: [{ name: "run", steps: [{ ...step, line: 40 }], fingerprint: "body" }],
      },
    ],
  });
  expect(compare({ commit, map: map([after]) }, map([moved]), []).changes).toEqual({});
});

test("a contract change alone marks only the service", () => {
  const { changes } = compare(
    { commit, map: map([service("a")]) },
    map([service("a", { fingerprint: "a-contract, documented" })]),
    [],
  );
  expect(changes).toEqual({ a: "changed" });
});

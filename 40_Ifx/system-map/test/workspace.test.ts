import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vite-plus/test";
import { analyze } from "../src/analyze/index";
import { tableRules } from "../src/analyze/rules";
import type { SystemMap, Step } from "../src/model";

// Integration: the sample system in `__fixtures__/sample` (see its README).
const root = fileURLToPath(new URL("./__fixtures__/sample", import.meta.url));
const key = (name: string) => `@sample/${name}-contract/${name}`;
const short = (step: Step) => {
  switch (step.type) {
    case "call":
      return `${step.service.split("/").pop()}.${step.operation}`;
    case "use":
      return `use ${step.service.split("/").pop()}`;
    case "enqueue":
      return `enqueue ${step.job}`;
    case "resource":
      return `table ${step.table.split("/").pop()}`;
  }
};

let map: SystemMap;
beforeAll(() => {
  map = analyze({ root });
}, 60_000);

const service = (name: string) => {
  const found = map.services.find((each) => each.name === name);
  if (!found) throw new Error(`no service ${name}`);
  return found;
};
const steps = (name: string, implementation: string, operation: string) =>
  service(name)
    .implementations.find((each) => each.name === implementation)
    ?.operations.find((each) => each.name === operation)
    ?.steps.map(short);

describe("the sample system", () => {
  test("finds every contract, with its kind", () => {
    const kinds = Object.fromEntries(map.services.map((each) => [each.className, each.kind]));
    expect(kinds).toEqual({
      WelcomeManagerGreetings: "manager",
      WelcomeManagerHistory: "manager",
      DeliveryManager: "manager",
      FormattingEngine: "engine",
      PunctuationEngine: "engine",
      MessageAccess: "resource-access",
      IdUtility: "utility",
      DatabaseUtility: "utility",
    });
    expect(service("welcome-manager/greetings").id).toBe(`${key("welcome-manager")}/greetings`);
    // No analysis gaps and no rule violations, apart from the database conventions: the sample's
    // one table keeps to the smallest shape that shows a ResourceAccess on Postgres.
    expect(map.diagnostics.filter((each) => !tableRules.has(each.rule ?? ""))).toEqual([]);
  });

  test("groups a manager module's services", () => {
    const modules = map.services
      .filter((each) => each.kind === "manager")
      .map((each) => [each.name, each.module]);
    expect(modules).toEqual([
      ["delivery-manager", "delivery-manager"],
      ["welcome-manager/greetings", "welcome-manager"],
      ["welcome-manager/history", "welcome-manager"],
    ]);
    expect(service("formatting-engine").module).toBeUndefined();
    // Each service of the module has its own implementation, in the module's one package.
    expect(steps("welcome-manager/history", "WelcomeManagerHistoryLive", "recent")).toEqual([
      "message-access.listRecent",
    ]);
  });

  test("follows a use case's calls in order, through helpers", () => {
    expect(
      steps("welcome-manager/greetings", "WelcomeManagerGreetingsLive", "welcomeLater"),
    ).toEqual([
      "formatting-engine.format",
      "punctuation-engine.punctuate",
      "id-utility.next",
      "message-access.store",
      "enqueue delivery",
    ]);
    // Engines don't call engines: the manager orchestrates them.
    expect(steps("formatting-engine", "FormattingEngineLive", "format")).toEqual([]);
  });

  test("runs a queued job through its worker, into a workflow's activities", () => {
    const delivery = map.jobs.find((each) => each.id === "delivery");
    expect(delivery?.handler?.client).toBe("@sample/worker");
    expect(delivery?.handler?.steps.map(short)).toEqual(["delivery-manager.deliver"]);
    const deliver = service("delivery-manager").implementations[0]?.operations[0]?.steps[0];
    expect(deliver).toMatchObject({ operation: "markDelivered", label: "mark-delivered" });
  });

  test("reaches the database through the utility", () => {
    expect(steps("message-access", "MessageAccessPostgres", "store")).toEqual([
      "database-utility.drizzle",
      "table messages",
    ]);
    expect(steps("message-access", "MessageAccessMemory", "store")).toEqual([]);
  });

  test("links a contract's signatures to the source of the workspace types they name", () => {
    const welcomeManager = service("welcome-manager/greetings");
    const welcomeLater = welcomeManager.operations.find((each) => each.name === "welcomeLater");
    // string and Effect come from dependencies, so they are not links.
    expect(welcomeLater?.references.map((each) => each.name)).toEqual([
      "Welcome",
      "InvalidName",
      "WelcomeUnavailable",
    ]);
    const type = (id: string | undefined) => map.types.find((each) => each.id === id);

    const welcome = type(welcomeLater?.references[0]?.type);
    expect(welcome?.package).toBe("@sample/welcome-manager-contract");
    // The Schema value and the type of the same name, each with its own line.
    expect(welcome?.declarations.map((each) => each.source.split("\n")[0])).toEqual([
      "export const Welcome = Schema.Struct({",
      "export type Welcome = typeof Welcome.Type;",
    ]);
    expect(welcome?.declarations[1]?.line).toBeGreaterThan(welcome?.declarations[0]?.line ?? 0);

    const invalidName = type(welcomeLater?.references[1]?.type);
    expect(invalidName?.declarations[0]?.source).toMatch(/^\/\*\* The name can't be welcomed/);

    // The contract class itself, which names the same types.
    const contract = type(welcomeManager.type);
    expect(contract?.declarations[0]?.source).toContain("export class WelcomeManagerGreetings");
    expect(contract?.references.map((each) => each.name)).toEqual([
      "InvalidName",
      "Welcome",
      "WelcomeUnavailable",
    ]);
  });

  test("opens an implementation's code", () => {
    const source = (serviceName: string, implementation: string) => {
      const found = service(serviceName).implementations.find(
        (each) => each.name === implementation,
      );
      return map.types.find((each) => each.id === found?.type);
    };
    const live = source("welcome-manager/greetings", "WelcomeManagerGreetingsLive");
    expect(live?.role).toBe("implementation");
    expect(live?.declarations[0]?.source).toContain(
      "export const WelcomeManagerGreetingsLive = Manager.layer(",
    );
    const database = source("database-utility", "DatabaseUtilityPostgres");
    expect(database?.package).toBe("@sample/database-utility-postgres");
    expect(database?.declarations[0]?.source).toContain(
      "export const DatabaseUtilityPostgres = Utility.layer(",
    );
    expect(
      map.types.find((each) => each.id === service("welcome-manager/greetings").type)?.role,
    ).toBe("contract");
  });

  test("maps the schema", () => {
    const messages = map.schema.tables.find((each) => each.name === "messages");
    const columns = Object.fromEntries(messages?.columns.map((each) => [each.name, each]) ?? []);
    // In MessageAccess's own schema, as the schema rule requires.
    expect(messages?.schema).toBe("message");
    expect(columns.id).toMatchObject({ primaryKey: true });
    expect(columns.status?.enumValues).toEqual(["pending", "delivered"]);
    expect(columns.stored_at).toMatchObject({ type: "timestamp", hasDefault: true, notNull: true });
  });

  test("finds the clients and what they wire", () => {
    expect(map.clients.map((each) => each.name)).toEqual(["web", "worker"]);
    const web = map.clients.find((each) => each.name === "web");
    expect(web?.calls.map(short).sort()).toEqual([
      "greetings.greet",
      "greetings.welcomeLater",
      "history.recent",
    ]);
    expect(web?.bindings).toContain("MessageAccessPostgres");
    expect(web?.bindings).toContain("DatabaseUtilityPostgres");
  });
});

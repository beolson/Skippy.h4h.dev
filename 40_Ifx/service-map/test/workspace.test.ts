import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vite-plus/test";
import { analyze } from "../src/analyze/index";
import type { ServiceMap, Step } from "../src/model";

// Integration: the sample services in this repository.
const root = fileURLToPath(new URL("../../..", import.meta.url));
const key = (name: string) => `@h4hkit/skippy-${name}-contract/${name}`;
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

let map: ServiceMap;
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

describe("this repository", () => {
  test("finds every contract, with its kind", () => {
    const kinds = Object.fromEntries(map.services.map((each) => [each.className, each.kind]));
    expect(kinds).toEqual({
      WelcomeManager: "manager",
      DeliveryManager: "manager",
      StartupManager: "manager",
      FormattingEngine: "engine",
      PunctuationEngine: "engine",
      MessageAccess: "resource-access",
      IdUtility: "utility",
      DatabaseUtility: "utility",
      QueueUtility: "utility",
    });
    expect(service("welcome-manager").id).toBe(key("welcome-manager"));
    // No analysis gaps and no rule violations.
    expect(map.diagnostics).toEqual([]);
  });

  test("follows a use case's calls in order, through helpers", () => {
    expect(steps("welcome-manager", "WelcomeManagerLive", "welcomeLater")).toEqual([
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
    expect(delivery?.handler?.client).toBe("@h4hkit/skippy-worker");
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

  test("maps the schema", () => {
    const messages = map.schema.tables.find((each) => each.name === "messages");
    const columns = Object.fromEntries(messages?.columns.map((each) => [each.name, each]) ?? []);
    expect(columns.id).toMatchObject({ primaryKey: true });
    expect(columns.status?.enumValues).toEqual(["pending", "delivered"]);
    expect(columns.stored_at).toMatchObject({ type: "timestamp", hasDefault: true, notNull: true });
  });

  test("finds the clients and what they wire", () => {
    expect(map.clients.map((each) => each.name)).toEqual([
      "skippy-cli",
      "skippy-web",
      "skippy-worker",
    ]);
    const web = map.clients.find((each) => each.name === "skippy-web");
    expect(web?.calls.map(short).sort()).toEqual([
      "welcome-manager.recent",
      "welcome-manager.welcome",
      "welcome-manager.welcomeLater",
    ]);
    expect(web?.bindings).toContain("MessageAccessPostgres");
  });
});

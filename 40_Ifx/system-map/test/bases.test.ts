import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vite-plus/test";
import { analyze } from "../src/analyze/index";
import { exportsRule, tableRules } from "../src/analyze/rules";
import type { Step, SystemMap } from "../src/model";

// A contract whose implementations share a base class (see `__fixtures__/bases/README.md`).
const root = fileURLToPath(new URL("./__fixtures__/bases", import.meta.url));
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

const implementation = (name: string) => {
  const found = map.services
    .find((each) => each.name === "feed-access")
    ?.implementations.find((each) => each.name === name);
  if (!found) throw new Error(`no implementation ${name}`);
  return found;
};
const steps = (name: string, operation: string) =>
  implementation(name)
    .operations.find((each) => each.name === operation)
    ?.steps.map(short);

describe("implementations that extend a base class", () => {
  test("each subclass is an implementation of the contract", () => {
    const feeds = map.services.find((each) => each.name === "feed-access");
    expect(feeds?.implementations.map((each) => each.name)).toEqual([
      "FeedAccessAtom",
      "FeedAccessFactory",
      "FeedAccessRss",
      "FeedAccessShorthand",
    ]);
    expect(implementation("FeedAccessRss").dependencies).toEqual([
      "@bases/database-utility-contract/database-utility",
      "@bases/http-utility-contract/http-utility",
    ]);
  });

  test("an inherited operation runs the subclass's hook, then the base's own code", () => {
    // `pull` is in the base; `this.fetchTitles` is RssFeed's, which calls the utility it was given.
    // The table is written by the store the base holds, `this.entries.store(…)`.
    expect(steps("FeedAccessRss", "pull")).toEqual([
      "http-utility.get",
      "database-utility.drizzle",
      "table entries",
    ]);
    expect(steps("FeedAccessAtom", "pull")).toEqual(["database-utility.drizzle", "table entries"]);
  });

  test("an overriding operation follows `super` into the base", () => {
    expect(steps("FeedAccessAtom", "list")).toEqual(["database-utility.drizzle", "table entries"]);
    expect(steps("FeedAccessRss", "list")).toEqual(["database-utility.drizzle", "table entries"]);
  });

  test("the base package may export its base class, and nothing else", () => {
    const broken = map.diagnostics.filter((each) => each.rule === exportsRule);
    expect(broken.map((each) => each.message.split(",")[0])).toEqual([
      "@bases/feed-access-base exports normalize",
    ]);
    // The fixture's table leaves out the database conventions, which other tests cover.
    expect(
      map.diagnostics.filter(
        (each) => each.rule !== exportsRule && !tableRules.has(each.rule ?? ""),
      ),
    ).toEqual([]);
  });
});

describe("implementations without a base class", () => {
  test("a shorthand property is followed to the local constant it names", () => {
    expect(steps("FeedAccessShorthand", "pull")).toEqual(["http-utility.get"]);
    expect(steps("FeedAccessShorthand", "list")).toEqual(["database-utility.drizzle"]);
  });

  test("a factory function that builds the service is followed", () => {
    expect(steps("FeedAccessFactory", "pull")).toEqual(["http-utility.get"]);
    expect(steps("FeedAccessFactory", "list")).toEqual(["database-utility.drizzle"]);
  });
});

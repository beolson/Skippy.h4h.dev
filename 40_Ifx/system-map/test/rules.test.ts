import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";
import { analyze } from "../src/analyze/index";
import { exportsRule } from "../src/analyze/rules";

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

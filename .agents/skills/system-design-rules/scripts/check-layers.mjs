#!/usr/bin/env node
// Checks what a design states against the layer, naming and schema rules, which `just design`
// doesn't: it only checks that the design fits the code.
// Usage: node check-layers.mjs <design.json> <map.json>   (map.json from `just map-json`)
import { readFileSync } from "node:fs";

const [designFile, mapFile] = process.argv.slice(2);
if (!designFile || !mapFile) {
  console.error("Usage: check-layers.mjs <design.json> <map.json>");
  process.exit(2);
}
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const design = read(designFile);
const map = read(mapFile);

const problems = [];
const suffix = { manager: "manager", engine: "engine", "resource-access": "access", utility: "utility" };
const allowed = {
  client: ["manager"],
  manager: ["engine", "resource-access", "utility"],
  engine: ["utility"],
  "resource-access": ["utility"],
  utility: [],
};
const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/** `ReceiptManagerAudits` -> `receipt-manager/audits`, as system-map derives it. */
const nameFromClass = (className, kind) => {
  const name = kebab(className);
  if (kind !== "manager" && kind !== "resource-access") return name;
  const mark = `-${suffix[kind]}-`;
  const at = name.indexOf(mark);
  return at < 0
    ? name
    : `${name.slice(0, at + mark.length - 1)}/${name.slice(at + mark.length)}`;
};
/** The service's name without its package: the last segment, or two for a module's service. */
const nameFromId = (id, kind) => {
  const parts = id.split("/");
  const module = parts.at(-2) ?? "";
  const inModule =
    (kind === "manager" || kind === "resource-access") &&
    module.endsWith(`-${suffix[kind]}`);
  return inModule ? `${module}/${parts.at(-1)}` : parts.at(-1);
};

// Every service there would be, by id and by name.
const services = new Map(
  map.services.map((each) => [each.id, { id: each.id, name: each.name, kind: each.kind }]),
);
const given = [];
for (const each of design.services ?? []) {
  const id = each.id ?? `${each.package}/${nameFromClass(each.className ?? "", each.kind)}`;
  if (each.remove) {
    services.delete(id);
    continue;
  }
  const existing = services.get(id);
  const kind = each.kind ?? existing?.kind;
  if (!kind) {
    problems.push(`${id}: not in the map, and the design gives no kind`);
    continue;
  }
  const service = { id, name: existing?.name ?? nameFromId(id, kind), kind };
  services.set(id, service);
  given.push({ ...service, isNew: !existing, operations: each.operations ?? [] });
}
const find = (name) =>
  services.get(name) ?? [...services.values()].find((each) => each.name === name);

// Every table there would be, with its schema.
const tables = new Map(
  map.schema.tables.map((each) => [each.id, { name: each.name, schema: each.schema }]),
);
for (const each of design.tables ?? []) {
  const id = each.id ?? `${each.package}/${each.name}`;
  if (each.remove) {
    tables.delete(id);
    continue;
  }
  const existing = tables.get(id);
  const table = {
    name: each.name ?? existing?.name ?? id.split("/").at(-1),
    schema: each.schema ?? existing?.schema ?? "public",
  };
  tables.set(id, table);
  const owners = [...services.values()].filter((service) => service.kind === "resource-access");
  if (!owners.some((service) => service.name.split("/")[0] === `${table.schema}-access`)) {
    problems.push(
      `table ${table.schema}.${table.name}: no ResourceAccess owns the schema "${table.schema}"`,
    );
  }
}
const findTable = (name) =>
  tables.get(name) ?? [...tables.values()].find((each) => each.name === name);

const checkCalls = (owner, kind, ownerName, calls = []) => {
  for (const call of calls) {
    if (call.startsWith("job:")) {
      if (kind !== "manager") problems.push(`${owner} queues ${call}: only a manager may queue a job`);
    } else if (call.startsWith("table:")) {
      const table = findTable(call.slice("table:".length));
      if (kind !== "resource-access" && kind !== "utility") {
        problems.push(`${owner} uses ${call}: only a ResourceAccess reaches a table`);
      } else if (
        kind === "resource-access" &&
        table &&
        `${table.schema}-access` !== ownerName.split("/")[0]
      ) {
        problems.push(`${owner} uses ${table.schema}.${table.name}, which another ResourceAccess owns`);
      }
    } else {
      const target = find(call.split("#")[0]);
      if (!target) continue; // `just design` reports it.
      if (!allowed[kind].includes(target.kind)) {
        problems.push(
          kind === "manager" && target.kind === "manager"
            ? `${owner} calls ${call}: a manager reaches another manager service only by a job`
            : `${owner} calls ${call}: a ${kind} may not call a ${target.kind}`,
        );
      }
    }
  }
};

for (const service of given) {
  if (service.isNew) {
    const [head, part, ...rest] = service.name.split("/");
    const end = suffix[service.kind];
    if (!new RegExp(`^[a-z]+-${end}$`).test(head)) {
      problems.push(`${service.name}: the name must be one lowercase word, then "-${end}"`);
    } else if (service.kind !== "engine" && head.endsWith(`ing-${end}`)) {
      problems.push(`${service.name}: only engines may use a gerund`);
    }
    if (rest.length > 0 || (part !== undefined && !/^[a-z]+$/.test(part))) {
      problems.push(`${service.name}: a module's service is one lowercase word after its module`);
    } else if (part?.endsWith("ing")) {
      problems.push(`${service.name}: only engines may use a gerund`);
    }
  }
  for (const operation of service.operations) {
    if (!operation.remove) {
      checkCalls(`${service.name}#${operation.name}`, service.kind, service.name, operation.calls);
    }
  }
}
for (const each of design.clients ?? []) checkCalls(`client ${each.id}`, "client", "", each.calls);
for (const each of design.jobs ?? []) {
  checkCalls(`job ${each.id}'s handler`, "client", "", each.handler?.calls);
}

if (problems.length === 0) {
  console.log("No layer, naming or schema problems in what the design states.");
} else {
  console.log(problems.map((each) => `- ${each}`).join("\n"));
  process.exitCode = 1;
}

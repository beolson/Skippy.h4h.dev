#!/usr/bin/env node
// Condenses a system map (`just map-json <file>`) to text short enough to read whole.
// Usage: node describe-map.mjs <map.json> [filter]
import { readFileSync } from "node:fs";

const [file, filter = ""] = process.argv.slice(2);
if (!file) {
  console.error("Usage: describe-map.mjs <map.json> [filter]");
  process.exit(2);
}
const map = JSON.parse(readFileSync(file, "utf8"));
const wanted = (...names) =>
  names.some((name) => name?.toLowerCase().includes(filter.toLowerCase()));
const oneLine = (text) => text.replace(/\s+/g, " ").trim();

const serviceName = new Map(map.services.map((service) => [service.id, service.name]));
const tableName = new Map(
  map.schema.tables.map((table) => [
    table.id,
    table.schema ? `${table.schema}.${table.name}` : table.name,
  ]),
);
const step = (each) => {
  if (each.type === "call") {
    return `${serviceName.get(each.service) ?? each.service}#${each.operation}`;
  }
  if (each.type === "use") return serviceName.get(each.service) ?? each.service;
  if (each.type === "enqueue") return `job:${each.job}`;
  return `table:${tableName.get(each.table) ?? each.table}`;
};
const steps = (list) => [...new Set(list.map(step))].join(", ") || "nothing";
const section = (title, lines) => {
  if (lines.length > 0) console.log(`\n# ${title}\n${lines.join("\n")}`);
};

section(
  "Clients",
  map.clients
    .filter((client) => wanted(client.id, ...client.calls.map(step)))
    .map((client) => `${client.id}\n    calls ${steps(client.calls)}`),
);

for (const kind of ["manager", "engine", "resource-access", "utility"]) {
  section(
    kind,
    map.services
      .filter((service) => service.kind === kind && wanted(service.id, service.className))
      .flatMap((service) => [
        `${service.name}  (${service.id})`,
        `    implementations: ${service.implementations.map((each) => each.name).join(", ") || "none"}`,
        ...service.operations.flatMap((operation) => {
          // Implementations that make the same calls share a line.
          const byCalls = new Map();
          for (const implementation of service.implementations) {
            const code = implementation.operations.find((each) => each.name === operation.name);
            if (!code) continue;
            const calls = steps(code.steps);
            byCalls.set(calls, [...(byCalls.get(calls) ?? []), implementation.name]);
          }
          return [
            `  ${oneLine(operation.signature)}`,
            ...[...byCalls].map(
              ([calls, names]) =>
                `      calls ${calls}${byCalls.size > 1 ? `  [${names.join(", ")}]` : ""}`,
            ),
          ];
        }),
      ]),
  );
}

section(
  "Jobs",
  map.jobs
    .filter((job) => wanted(job.id, job.package))
    .map(
      (job) =>
        `${job.id}  (${job.package}) ${job.handler ? `run by ${job.handler.client}, calls ${steps(job.handler.steps)}` : "no handler"}`,
    ),
);

section(
  "Tables",
  map.schema.tables
    .filter((table) => wanted(tableName.get(table.id), table.package))
    .flatMap((table) => [
      `${tableName.get(table.id)}  (${table.id})`,
      ...table.columns.map((column) => {
        const reference =
          column.references &&
          `-> ${tableName.get(column.references.table) ?? column.references.table}.${column.references.column}`;
        const details = [
          column.type,
          column.primaryKey && "key",
          column.identity && "identity",
          column.notNull && !column.primaryKey && "not null",
          column.unique && "unique",
          column.enumValues && `(${column.enumValues.join("|")})`,
          reference,
        ];
        return `    ${column.name}: ${details.filter(Boolean).join(" ")}`;
      }),
    ]),
);

section(
  "Diagnostics",
  map.diagnostics.map((each) => `${each.rule ?? each.level}: ${each.message}`),
);

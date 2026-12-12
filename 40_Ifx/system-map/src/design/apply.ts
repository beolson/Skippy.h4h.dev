import { fingerprint } from "../analyze/fingerprint";
import type * as M from "../model";
import type { Design, DesignColumn, DesignOperation } from "./format";

/** A deep, writable copy of a map's types, to build the proposed map in. */
type Draft<T> =
  T extends ReadonlyArray<infer U>
    ? Array<Draft<U>>
    : T extends object
      ? { -readonly [K in keyof T]: Draft<T[K]> }
      : T;

export interface Applied {
  /** The map once the design is built. */
  readonly map: M.SystemMap;
  readonly problems: ReadonlyArray<M.Diagnostic>;
  /** Notes on items, keyed as `SystemDiff.changes` is. */
  readonly notes: Readonly<Record<string, string>>;
}

/** Whitespace aside, as fingerprints compare code. */
const normalized = (text: string) => text.replace(/\s+/g, " ").trim();

/** A contract operation's signature as the analysis writes it. */
const signatureOf = (text: string) => normalized(text).replace(/;$/, "");

/** `ReceiptManager` → `receipt-manager`. */
const kebab = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .toLowerCase();

/** `stored_at` → `storedAt`. */
const camel = (name: string) =>
  name.replace(/[_-]+([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

/** What a step does, without where it is: two steps with the same key do the same thing. */
const stepKey = (step: M.Step) => {
  switch (step.type) {
    case "call":
      return `${step.service}#${step.operation}`;
    case "use":
      return step.service;
    case "enqueue":
      return `job:${step.job}`;
    case "resource":
      return `table:${step.table}`;
  }
};

/** JSON with every object's keys sorted, so key order doesn't count as a difference. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, each: unknown) =>
    each && typeof each === "object" && !Array.isArray(each)
      ? Object.fromEntries(Object.entries(each).sort(([a], [b]) => a.localeCompare(b)))
      : each,
  );

const identifiers = (text: string) => new Set(text.match(/[A-Za-z_$][\w$]*/g) ?? []);

/**
 * Applies a design to the map of the code: the map the code would have once the design is built.
 * What the design restates without changing is left exactly as it is, so that comparing the two
 * maps shows only what is still to be done. Problems are reported, never thrown.
 */
export const applyDesign = (current: M.SystemMap, design: Design, file: string): Applied => {
  const map = structuredClone(current) as Draft<M.SystemMap>;
  const problems: Array<M.Diagnostic> = [];
  const notes: Record<string, string> = {};
  const at = { file, line: 1 };
  const problem = (message: string, level: M.Diagnostic["level"] = "error") =>
    problems.push({ level, message, file });
  const note = (key: string, text: string | undefined) => {
    if (text) notes[key] = text;
  };
  /** Operations and types whose references to recompute, once every type is known. */
  const relink = new Set<{ signature: string; references: Array<M.TypeReference> }>();
  const relinkTypes = new Set<Draft<M.TypeSource>>();

  // ---------------------------------------------------------------------------------- types
  for (const given of design.types ?? []) {
    const index = map.types.findIndex(
      (type) => type.name === given.name && type.package === given.package && !type.role,
    );
    const existing = map.types[index];
    const label = `Type ${given.name} (${given.package})`;
    if (given.remove) {
      if (existing) {
        map.types.splice(index, 1);
        note(existing.id, given.notes);
      } else problem(`${label}: there is no such type to remove.`);
      continue;
    }
    if (given.source === undefined) {
      if (existing) note(existing.id, given.notes);
      else problem(`${label}: a new type needs its source.`);
      continue;
    }
    if (existing) {
      note(existing.id, given.notes);
      const now = existing.declarations.map((each) => each.source).join("\n");
      if (normalized(now) === normalized(given.source)) continue;
      existing.declarations = [{ file: existing.file, line: existing.line, source: given.source }];
      existing.fingerprint = fingerprint(given.source);
      relinkTypes.add(existing);
    } else {
      const type: Draft<M.TypeSource> = {
        id: `${file}#${given.name}`,
        name: given.name,
        package: given.package,
        ...at,
        declarations: [{ ...at, source: given.source }],
        references: [],
        fingerprint: fingerprint(given.source),
      };
      map.types.push(type);
      note(type.id, given.notes);
      relinkTypes.add(type);
    }
  }

  const tableNamed = (name: string) => {
    const exact = map.schema.tables.find((table) => table.id === name);
    if (exact) return exact;
    const named = map.schema.tables.filter((table) => table.name === name);
    return named.length === 1 ? named[0] : undefined;
  };

  // --------------------------------------------------------------------------------- tables
  /** A column's fields, its fingerprint aside, in a fixed order. */
  const columnFields = (column: Draft<M.Column>) => {
    const { fingerprint: _, ...fields } = column;
    return canonical(fields);
  };
  const mergeColumn = (table: Draft<M.Table>, given: DesignColumn): Draft<M.Column> | undefined => {
    const { notes: _notes, remove: _remove, ...fields } = given;
    const existing = table.columns.find((column) => column.name === given.name);
    if (!existing && !given.type) {
      problem(`Column ${table.name}.${given.name}: a new column needs its type.`);
      return undefined;
    }
    const references = fields.references && {
      table: tableNamed(fields.references.table)?.id ?? fields.references.table,
      column: fields.references.column,
    };
    const merged: Draft<M.Column> = {
      property: camel(given.name),
      notNull: false,
      primaryKey: false,
      unique: false,
      hasDefault: false,
      fingerprint: "",
      ...existing,
      ...(structuredClone(fields) as Draft<typeof fields>),
      ...(references ? { references } : {}),
      type: given.type ?? existing?.type ?? "",
    };
    if (existing && columnFields(existing) === columnFields(merged)) return existing;
    merged.fingerprint = fingerprint(columnFields(merged));
    return merged;
  };
  for (const given of design.tables ?? []) {
    const id =
      given.id ?? (given.package && given.name ? `${given.package}/${given.name}` : undefined);
    if (!id) {
      problem(`Table ${given.name ?? "?"}: give its id, or its package and name.`);
      continue;
    }
    const index = map.schema.tables.findIndex((table) => table.id === id);
    let table = map.schema.tables[index];
    note(id, given.notes);
    if (given.remove) {
      if (table) map.schema.tables.splice(index, 1);
      else problem(`Table ${id}: there is no such table to remove.`);
      continue;
    }
    if (!table) {
      const name = given.name ?? id.split("/").pop() ?? id;
      table = {
        id,
        name,
        variable: camel(name),
        dialect: given.dialect ?? "pg",
        schema: given.schema ?? (given.dialect && given.dialect !== "pg" ? "" : "public"),
        package: given.package ?? id.slice(0, id.lastIndexOf("/")),
        ...at,
        columns: [],
        fingerprint: fingerprint(file, id),
      };
      map.schema.tables.push(table);
    } else if (given.schema !== undefined && given.schema !== table.schema) {
      table.schema = given.schema;
      table.fingerprint = fingerprint(table.fingerprint, given.schema);
    }
    for (const column of given.columns ?? []) {
      note(`${id}.${column.name}`, column.notes);
      const position = table.columns.findIndex((each) => each.name === column.name);
      if (column.remove) {
        if (position >= 0) table.columns.splice(position, 1);
        else problem(`Column ${table.name}.${column.name}: there is no such column to remove.`);
        continue;
      }
      const merged = mergeColumn(table, column);
      if (!merged) continue;
      if (position >= 0) table.columns[position] = merged;
      else table.columns.push(merged);
    }
  }

  // ------------------------------------------------------------------------------- services
  const removedServices = new Set<string>();
  /** Calls to resolve once every service, job and table is known. */
  const pending: Array<{
    owner: string;
    calls: ReadonlyArray<string>;
    apply: (steps: Array<M.Step>) => void;
  }> = [];

  /** Gives an operation of an existing service the steps `calls` names, in every implementation. */
  const setCalls = (service: Draft<M.Service>, operation: string, calls: ReadonlyArray<string>) =>
    pending.push({
      owner: `${service.className}.${operation}`,
      calls,
      apply: (wanted) => {
        const implementations = service.implementations
          .map((implementation) =>
            implementation.operations.find((each) => each.name === operation),
          )
          .filter((each) => each !== undefined);
        const now = new Set(implementations.flatMap((each) => each.steps.map(stepKey)));
        const keys = new Set(wanted.map(stepKey));
        const added = wanted.filter((step) => !now.has(stepKey(step)));
        const removed = new Set([...now].filter((key) => !keys.has(key)));
        if (added.length === 0 && removed.size === 0) return;
        for (const each of implementations) {
          each.steps = [...each.steps.filter((step) => !removed.has(stepKey(step))), ...added];
          each.fingerprint = fingerprint(each.fingerprint, "design");
        }
      },
    });

  const addOperation = (service: Draft<M.Service>, given: DesignOperation) => {
    if (given.signature === undefined) {
      problem(`${service.className}.${given.name}: a new operation needs its signature.`);
      return;
    }
    const operation: Draft<M.Operation> = {
      name: given.name,
      signature: signatureOf(given.signature),
      references: [],
      fingerprint: fingerprint(given.signature),
      ...at,
    };
    service.operations.push(operation);
    relink.add(operation);
    const codes = service.implementations.map((implementation) => {
      const code: Draft<M.ImplementationOperation> = {
        name: given.name,
        steps: [],
        fingerprint: fingerprint(given.signature ?? "", "design"),
      };
      implementation.operations.push(code);
      return code;
    });
    if (given.calls) {
      pending.push({
        owner: `${service.className}.${given.name}`,
        calls: given.calls,
        apply: (steps) => {
          for (const code of codes) code.steps = [...steps];
        },
      });
    }
  };

  for (const given of design.services ?? []) {
    const id =
      given.id ??
      (given.package && given.className ? `${given.package}/${kebab(given.className)}` : undefined);
    if (!id) {
      problem(`Service ${given.className ?? "?"}: give its id, or its package and className.`);
      continue;
    }
    const index = map.services.findIndex((service) => service.id === id);
    let service = map.services[index];
    note(id, given.notes);
    if (given.remove) {
      if (service) {
        map.services.splice(index, 1);
        removedServices.add(id);
      } else problem(`Service ${id}: there is no such service to remove.`);
      continue;
    }
    if (!service) {
      if (!given.kind || !given.className || !given.package) {
        problem(`Service ${id}: a new service needs its kind, className and package.`);
        continue;
      }
      service = {
        id,
        name: id.split("/").pop() ?? id,
        className: given.className,
        kind: given.kind,
        package: given.package,
        ...at,
        operations: [],
        implementations: [
          {
            name: `${given.className} (proposed)`,
            package: given.package,
            ...at,
            style: "design",
            dependencies: [],
            operations: [],
            fingerprint: fingerprint(file, id),
          },
        ],
        fingerprint: fingerprint(file, id),
      };
      map.services.push(service);
    } else if (
      (given.kind && given.kind !== service.kind) ||
      (given.className && given.className !== service.className)
    ) {
      service.kind = given.kind ?? service.kind;
      service.className = given.className ?? service.className;
      service.fingerprint = fingerprint(service.fingerprint, service.kind, service.className);
    }

    for (const operation of given.operations ?? []) {
      const key = `${id}#${operation.name}`;
      note(key, operation.notes);
      const existing = service.operations.find((each) => each.name === operation.name);
      if (operation.remove) {
        if (!existing) {
          problem(`${service.className}.${operation.name}: there is no such operation to remove.`);
          continue;
        }
        service.operations = service.operations.filter((each) => each !== existing);
        for (const implementation of service.implementations) {
          implementation.operations = implementation.operations.filter(
            (each) => each.name !== operation.name,
          );
        }
        continue;
      }
      if (!existing) {
        addOperation(service, operation);
        continue;
      }
      if (
        operation.signature !== undefined &&
        signatureOf(operation.signature) !== existing.signature
      ) {
        existing.signature = signatureOf(operation.signature);
        existing.fingerprint = fingerprint(operation.signature);
        relink.add(existing);
      }
      if (operation.calls) setCalls(service, operation.name, operation.calls);
    }
  }

  // ----------------------------------------------------------------------- jobs and clients
  for (const given of design.jobs ?? []) {
    note(given.id, given.notes);
    const index = map.jobs.findIndex((job) => job.id === given.id);
    let job = map.jobs[index];
    if (given.remove) {
      if (job) map.jobs.splice(index, 1);
      else problem(`Job ${given.id}: there is no such job to remove.`);
      continue;
    }
    if (!job) {
      if (!given.package) {
        problem(`Job ${given.id}: a new job needs its package.`);
        continue;
      }
      const name = `${given.id.replace(/(^|[-_\s]+)([a-z])/g, (_, __, letter: string) => letter.toUpperCase())}Job`;
      job = {
        id: given.id,
        name,
        package: given.package,
        ...at,
        fingerprint: fingerprint(file, given.id),
      };
      map.jobs.push(job);
    }
    const handler = given.handler;
    if (handler) {
      const target = job;
      pending.push({
        owner: `Job ${given.id}`,
        calls: handler.calls,
        apply: (steps) => {
          const now = target.handler;
          if (
            now?.client === handler.client &&
            JSON.stringify(now.steps.map(stepKey).sort()) ===
              JSON.stringify(steps.map(stepKey).sort())
          ) {
            return;
          }
          target.handler = { client: handler.client, steps };
          target.fingerprint = fingerprint(target.fingerprint, "design");
        },
      });
    }
  }

  for (const given of design.clients ?? []) {
    note(given.id, given.notes);
    const index = map.clients.findIndex((client) => client.id === given.id);
    let client = map.clients[index];
    if (given.remove) {
      if (client) map.clients.splice(index, 1);
      else problem(`Client ${given.id}: there is no such client to remove.`);
      continue;
    }
    if (!client) {
      client = {
        id: given.id,
        name: given.id.split("/").pop() ?? given.id,
        package: given.id,
        dir: "",
        entries: [],
        calls: [],
        bindings: [],
        fingerprint: fingerprint(file, given.id),
      };
      map.clients.push(client);
    }
    if (given.calls) {
      const target = client;
      pending.push({
        owner: `Client ${given.id}`,
        calls: given.calls,
        apply: (wanted) => {
          const now = new Set(target.calls.map(stepKey));
          const keys = new Set(wanted.map(stepKey));
          const added = wanted.filter((step) => !now.has(stepKey(step)));
          if (added.length === 0 && [...now].every((key) => keys.has(key))) return;
          target.calls = [...target.calls.filter((step) => keys.has(stepKey(step))), ...added];
          target.fingerprint = fingerprint(target.fingerprint, "design");
        },
      });
    }
  }

  // ---------------------------------------------------------------------------------- calls
  const serviceNamed = (name: string) => {
    const exact = map.services.find((service) => service.id === name);
    if (exact) return exact;
    const named = map.services.filter((service) => service.name === name);
    return named.length === 1 ? named[0] : undefined;
  };
  const resolve = (owner: string, call: string): M.Step | undefined => {
    if (call.startsWith("job:")) {
      const job = call.slice("job:".length);
      if (map.jobs.some((each) => each.id === job)) return { type: "enqueue", job, ...at };
      problem(`${owner} queues ${job}, which is not a job.`);
      return undefined;
    }
    if (call.startsWith("table:")) {
      const table = tableNamed(call.slice("table:".length));
      if (table) return { type: "resource", table: table.id, ...at };
      problem(`${owner} uses table ${call.slice("table:".length)}, which is not a table.`);
      return undefined;
    }
    const hash = call.lastIndexOf("#");
    const name = hash >= 0 ? call.slice(0, hash) : call;
    const service = serviceNamed(name);
    if (!service) {
      problem(
        removedServices.has(name)
          ? `${owner} calls ${name}, which this design removes.`
          : `${owner} calls ${name}, which is not a service (or the name is ambiguous: use its id).`,
      );
      return undefined;
    }
    if (hash < 0) return { type: "use", service: service.id, ...at };
    const operation = call.slice(hash + 1);
    if (!service.operations.some((each) => each.name === operation)) {
      problem(
        `${owner} calls ${service.className}.${operation}, which is not one of its operations.`,
      );
      return undefined;
    }
    return { type: "call", service: service.id, operation, ...at };
  };
  for (const each of pending) {
    each.apply(
      each.calls.map((call) => resolve(each.owner, call)).filter((step) => step !== undefined),
    );
  }

  // Calls to what the design removes go too, and say so. Calls the analysis couldn't place stay.
  const targets = (each: M.SystemMap | Draft<M.SystemMap>) =>
    new Set([
      ...each.services.flatMap((service) => [
        service.id,
        ...service.operations.map((operation) => `${service.id}#${operation.name}`),
      ]),
      ...each.jobs.map((job) => `job:${job.id}`),
      ...each.schema.tables.map((table) => `table:${table.id}`),
    ]);
  const before = targets(current);
  const after = targets(map);
  const exists = (step: M.Step) => {
    const key = stepKey(step);
    return !before.has(key) || after.has(key);
  };
  const prune = (owner: string, steps: Array<Draft<M.Step>>) => {
    const kept = steps.filter((step) => exists(step));
    for (const step of steps.filter((each) => !kept.includes(each))) {
      problem(
        `${owner} still ${stepKey(step).startsWith("job:") ? "queues" : "uses"} ${stepKey(step)}, which this design removes.`,
        "warning",
      );
    }
    return kept.length === steps.length ? steps : kept;
  };
  for (const service of map.services) {
    for (const implementation of service.implementations) {
      for (const operation of implementation.operations) {
        operation.steps = prune(`${service.className}.${operation.name}`, operation.steps);
      }
      implementation.dependencies = implementation.dependencies.filter(
        (dependency) => !removedServices.has(dependency),
      );
      if (implementation.style === "design") {
        implementation.dependencies = [
          ...new Set(
            implementation.operations.flatMap((operation) =>
              operation.steps.flatMap((step) =>
                step.type === "call" || step.type === "use" ? [step.service] : [],
              ),
            ),
          ),
        ];
      }
    }
  }
  for (const client of map.clients) client.calls = prune(client.name, client.calls);
  for (const job of map.jobs) {
    if (job.handler) job.handler.steps = prune(`Job ${job.id}`, job.handler.steps);
  }
  for (const table of map.schema.tables) {
    for (const column of table.columns) {
      const references = column.references;
      if (!references) continue;
      const target = tableNamed(references.table);
      if (!target) {
        problem(
          `Column ${table.name}.${column.name} refers to ${references.table}, which is not a table.`,
        );
      } else if (!target.columns.some((each) => each.name === references.column)) {
        problem(
          `Column ${table.name}.${column.name} refers to ${target.name}.${references.column}, which is not a column.`,
        );
      } else if (target.id !== references.table) {
        column.references = { table: target.id, column: references.column };
      }
    }
  }

  // ----------------------------------------------------------------- links to type sources
  const byName = new Map<string, string>();
  for (const type of map.types) {
    if (type.role !== "implementation" && !byName.has(type.name)) byName.set(type.name, type.id);
  }
  const referencesIn = (text: string, self?: string) =>
    [...identifiers(text)].flatMap((name): Array<M.TypeReference> => {
      const type = byName.get(name);
      return type && type !== self ? [{ name, type }] : [];
    });
  for (const operation of relink) operation.references = referencesIn(operation.signature);
  for (const type of relinkTypes) {
    type.references = referencesIn(
      type.declarations.map((each) => each.source).join("\n"),
      type.id,
    );
  }

  return { map: map as M.SystemMap, problems, notes };
};

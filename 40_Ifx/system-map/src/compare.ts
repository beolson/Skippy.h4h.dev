import type { Change, ChangedFile, Commit, SystemDiff, SystemMap } from "./model";

/** Adds an entry for each item that was added, removed or changed between two lists. */
const diffBy = <T>(
  changes: Record<string, Change>,
  base: ReadonlyArray<T>,
  current: ReadonlyArray<T>,
  key: (item: T) => string,
  changed: (before: T, after: T) => boolean,
) => {
  const before = new Map(base.map((item) => [key(item), item]));
  const after = new Map(current.map((item) => [key(item), item]));
  for (const [id, item] of after) {
    const old = before.get(id);
    if (!old) changes[id] = "added";
    else if (changed(old, item)) changes[id] = "changed";
  }
  for (const id of before.keys()) if (!after.has(id)) changes[id] = "removed";
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What the steps do, without where they are: moving code doesn't change a call chain. */
const chain = (steps: ReadonlyArray<object>) =>
  steps.map((step) => ({ ...step, file: undefined, line: undefined }));

/** Compares the map of `base` (a commit) with the map of the working tree. */
export const compare = (
  base: { readonly commit: Commit; readonly map: SystemMap },
  current: SystemMap,
  files: ReadonlyArray<ChangedFile>,
): SystemDiff => ({
  base: { kind: "commit", commit: base.commit },
  baseMap: base.map,
  changes: changesBetween(base.map, current),
  files,
});

/** What was added, removed and changed from `baseMap` to `current`, keyed as `SystemDiff.changes`. */
export const changesBetween = (baseMap: SystemMap, current: SystemMap): Record<string, Change> => {
  const changes: Record<string, Change> = {};

  // Implementations, then operations: a service changed when anything in it did.
  const implementations = (map: SystemMap) =>
    map.services.flatMap((service) =>
      service.implementations.map((implementation) => ({ service: service.id, implementation })),
    );
  diffBy(
    changes,
    implementations(baseMap),
    implementations(current),
    ({ service, implementation }) => `${service}@${implementation.name}`,
    (a, b) =>
      a.implementation.fingerprint !== b.implementation.fingerprint ||
      !same(
        a.implementation.operations.map((each) => [each.fingerprint, chain(each.steps)]),
        b.implementation.operations.map((each) => [each.fingerprint, chain(each.steps)]),
      ),
  );

  // An implementation's operations: the code that does each one.
  const code = (map: SystemMap) =>
    map.services.flatMap((service) =>
      service.implementations.flatMap((implementation) =>
        implementation.operations.map((operation) => ({
          id: `${service.id}@${implementation.name}#${operation.name}`,
          operation,
        })),
      ),
    );
  diffBy(
    changes,
    code(baseMap),
    code(current),
    (each) => each.id,
    (a, b) =>
      a.operation.fingerprint !== b.operation.fingerprint ||
      !same(chain(a.operation.steps), chain(b.operation.steps)),
  );

  // A contract's operations: only their signatures. What changed in the code is above.
  const operations = (map: SystemMap) =>
    map.services.flatMap((service) =>
      service.operations.map((operation) => ({
        id: `${service.id}#${operation.name}`,
        signature: operation.fingerprint,
      })),
    );
  diffBy(
    changes,
    operations(baseMap),
    operations(current),
    (each) => each.id,
    (a, b) => a.signature !== b.signature,
  );

  diffBy(
    changes,
    baseMap.services,
    current.services,
    (service) => service.id,
    (a, b) =>
      a.fingerprint !== b.fingerprint ||
      a.operations.some((operation) => changes[`${a.id}#${operation.name}`]) ||
      b.operations.some((operation) => changes[`${b.id}#${operation.name}`]) ||
      a.implementations.some((each) => changes[`${a.id}@${each.name}`]) ||
      b.implementations.some((each) => changes[`${b.id}@${each.name}`]),
  );

  diffBy(
    changes,
    baseMap.clients,
    current.clients,
    (client) => client.id,
    (a, b) => a.fingerprint !== b.fingerprint || !same(chain(a.calls), chain(b.calls)),
  );
  diffBy(
    changes,
    baseMap.jobs,
    current.jobs,
    (job) => job.id,
    (a, b) =>
      a.fingerprint !== b.fingerprint ||
      !same(chain(a.handler?.steps ?? []), chain(b.handler?.steps ?? [])),
  );

  const columns = (map: SystemMap) =>
    map.schema.tables.flatMap((table) =>
      table.columns.map((column) => ({ id: `${table.id}.${column.name}`, column })),
    );
  diffBy(
    changes,
    columns(baseMap),
    columns(current),
    (each) => each.id,
    (a, b) => !same(a.column, b.column),
  );
  diffBy(
    changes,
    baseMap.schema.tables,
    current.schema.tables,
    (table) => table.id,
    (a, b) =>
      a.fingerprint !== b.fingerprint ||
      !same(
        a.columns.map((each) => each.fingerprint),
        b.columns.map((each) => each.fingerprint),
      ),
  );

  diffBy(
    changes,
    baseMap.types,
    current.types,
    (type) => type.id,
    (a, b) => a.fingerprint !== b.fingerprint,
  );

  return changes;
};

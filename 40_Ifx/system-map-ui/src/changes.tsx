import type {
  Change,
  ChangedFile,
  CommitList,
  Service,
  SystemDiff,
  SystemMap,
  Table,
} from "@h4hkit/system-map/model";
import { spaced, stereotype } from "./graph";
import { ChangeBadge } from "./nodes";

/**
 * The working tree's map plus what the base commit had and the working tree no longer does, so
 * removed items can be drawn and opened.
 */
export const union = (map: SystemMap, diff: SystemDiff | undefined): SystemMap => {
  if (!diff) return map;
  const missing = <T extends { id: string }>(now: ReadonlyArray<T>, then: ReadonlyArray<T>) => {
    const ids = new Set(now.map((each) => each.id));
    return [...now, ...then.filter((each) => !ids.has(each.id))];
  };
  const base = diff.baseMap;
  return {
    ...map,
    services: missing(map.services, base.services),
    clients: missing(map.clients, base.clients),
    jobs: missing(map.jobs, base.jobs),
    schema: { tables: missing(map.schema.tables, base.schema.tables) },
    types: missing(map.types ?? [], base.types ?? []),
  };
};

/** The source of a table's declaration, when the map has it. */
export const tableSource = (map: SystemMap, table: Table) =>
  map.types?.find((type) => type.file === table.file && type.name === table.variable);

/** Every file a service's code is in: its contract, its implementations and what they follow. */
export const serviceFiles = (service: Service): Set<string> => {
  const files = new Set([service.file]);
  for (const implementation of service.implementations) {
    files.add(implementation.file);
    for (const operation of implementation.operations) {
      for (const step of operation.steps) files.add(step.file);
    }
  }
  return files;
};

/** The changed files among `files`, matching a renamed file by either path. */
export const changedAmong = (
  diff: SystemDiff,
  files: ReadonlySet<string> | ((path: string) => boolean),
): Array<ChangedFile> => {
  const has = typeof files === "function" ? files : (path: string) => files.has(path);
  return diff.files.filter((file) => has(file.path) || (file.from !== undefined && has(file.from)));
};

const subjectLength = 64;
const short = (text: string) =>
  text.length > subjectLength ? `${text.slice(0, subjectLength - 1)}…` : text;

/** The header's "Compare with" selector. */
export const CompareSelect = ({
  list,
  base,
  busy,
  onChange,
}: {
  list: CommitList;
  base: string | undefined;
  busy: boolean;
  onChange: (sha: string | undefined) => void;
}) => (
  <label className="compare">
    <span className="muted">Compare with</span>
    <select
      value={base ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
      disabled={busy}
    >
      <option value="">Nothing</option>
      {list.commits.map((commit) => {
        const head = commit.sha === list.head;
        const label = head
          ? list.dirty
            ? `HEAD ${commit.short}: uncommitted changes`
            : `HEAD ${commit.short} ${short(commit.subject)}`
          : commit.branchPoint
            ? `${commit.short} ${list.defaultBranch} (branch point): ${short(commit.subject)}`
            : `${commit.short} ${short(commit.subject)}`;
        return (
          <option
            key={commit.sha}
            value={commit.sha}
            title={`${commit.subject}\n${commit.author}, ${new Date(commit.date).toLocaleString()}`}
          >
            {label}
          </option>
        );
      })}
    </select>
    {busy && <span className="muted">Analyzing…</span>}
  </label>
);

/** Files that changed, each opening its diff. */
export const ChangedFiles = ({
  files,
  onOpen,
}: {
  files: ReadonlyArray<ChangedFile>;
  onOpen: (path: string) => void;
}) => (
  <ul className="plain files">
    {files.map((file) => (
      <li key={file.path}>
        <ChangeBadge change={file.change} />
        <div>
          <button
            type="button"
            className="link"
            title={file.path}
            onClick={() => onOpen(file.path)}
          >
            {file.path.split("/").pop()}
          </button>{" "}
          <span className="stat">
            {file.added > 0 && <span className="plus">+{file.added}</span>}{" "}
            {file.removed > 0 && <span className="minus">−{file.removed}</span>}
          </span>
          <div className="where">{file.path.split("/").slice(0, -1).join("/")}</div>
          {file.from && <div className="muted">from {file.from}</div>}
        </div>
      </li>
    ))}
  </ul>
);

interface Entry {
  readonly id: string;
  readonly label: string;
  readonly change: Change;
}

/** Every changed item, grouped, each opening what it is: a box or a type's source. */
export const ChangesPanel = ({
  map,
  diff,
  onSelect,
  onOpenType,
  onOpenFile,
}: {
  /** The union of both versions. */
  map: SystemMap;
  diff: SystemDiff;
  onSelect: (id: string) => void;
  onOpenType: (id: string) => void;
  onOpenFile: (path: string) => void;
}) => {
  const entries = <T extends { id: string }>(items: ReadonlyArray<T>, label: (item: T) => string) =>
    items.flatMap((item): Array<Entry> => {
      const change = diff.changes[item.id];
      return change ? [{ id: item.id, label: label(item), change }] : [];
    });
  const groups: Array<{ title: string; entries: Array<Entry>; open: (id: string) => void }> = [
    {
      title: "Services",
      entries: entries(
        map.services,
        (service) => `${spaced(service.className)} «${stereotype[service.kind]}»`,
      ),
      open: onSelect,
    },
    { title: "Clients", entries: entries(map.clients, (client) => client.name), open: onSelect },
    {
      title: "Tables",
      entries: entries(map.schema.tables, (table) => table.name),
      open: onSelect,
    },
    {
      title: "Types",
      // Contracts and implementations are listed with their services.
      entries: entries(
        (map.types ?? []).filter(
          (type) =>
            !type.role &&
            !map.schema.tables.some(
              (table) => table.file === type.file && table.variable === type.name,
            ),
        ),
        (type) => type.name,
      ),
      open: onOpenType,
    },
    { title: "Jobs", entries: entries(map.jobs, (job) => job.id), open: () => undefined },
  ];
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0);
  return (
    <div className="panel">
      <h2>Changes since {diff.base.short}</h2>
      <p className="muted">
        {diff.base.subject}. Compared with the working tree, uncommitted changes included.
      </p>
      {diff.baseMap.diagnostics.length > 0 && (
        <div className="notice">
          The base commit analyzed with {diff.baseMap.diagnostics.length} diagnostics, so this
          comparison may be incomplete.
        </div>
      )}
      {count === 0 && <p className="muted">No service, table or type changed.</p>}
      {groups
        .filter((group) => group.entries.length > 0)
        .map((group) => (
          <div key={group.title} className="group">
            <h3>{group.title}</h3>
            <ul className="plain">
              {group.entries.map((entry) => (
                <li key={entry.id}>
                  <ChangeBadge change={entry.change} />{" "}
                  {group.title === "Jobs" ? (
                    entry.label
                  ) : (
                    <button type="button" className="link" onClick={() => group.open(entry.id)}>
                      {entry.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      <details>
        <summary>
          {diff.files.length} file{diff.files.length === 1 ? "" : "s"} changed
        </summary>
        <ChangedFiles files={diff.files} onOpen={onOpenFile} />
      </details>
    </div>
  );
};

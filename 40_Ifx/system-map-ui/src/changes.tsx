import type {
  Change,
  ChangedFile,
  CommitList,
  DesignEntry,
  DiffBase,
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

/** The value of a design in the "Compare with" selector: this, then its file. */
export const designPrefix = "design:";

/** Tells one comparison from another. */
export const diffKey = (base: DiffBase) =>
  base.kind === "commit" ? base.commit.sha : `${designPrefix}${base.design.file}`;

/** The header's "Compare with" selector: earlier commits, and proposed designs. */
export const CompareSelect = ({
  list,
  designs,
  base,
  busy,
  onChange,
}: {
  list: CommitList | undefined;
  designs: ReadonlyArray<DesignEntry>;
  base: string | undefined;
  busy: boolean;
  onChange: (value: string | undefined) => void;
}) => (
  <label className="compare">
    <span className="muted">Compare with</span>
    <select
      value={base ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
      disabled={busy}
    >
      <option value="">Nothing</option>
      {designs.length > 0 && (
        <optgroup label="Proposed designs">
          {designs.map((design) => (
            <option
              key={design.file}
              value={`${designPrefix}${design.file}`}
              title={design.summary ? `${design.file}\n${design.summary}` : design.file}
            >
              Design: {short(design.title)}
            </option>
          ))}
        </optgroup>
      )}
      {list && list.commits.length > 0 && (
        <optgroup label="Commits">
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
        </optgroup>
      )}
    </select>
    {busy && <span className="muted">Analyzing…</span>}
  </label>
);

/** How many items a diff adds, changes and removes, counting each box and each part of one. */
const counts = (diff: SystemDiff) => {
  const totals: Record<Change, number> = { added: 0, changed: 0, removed: 0 };
  for (const [key, change] of Object.entries(diff.changes)) {
    // An implementation's code (`<service id>@<implementation>`) is counted with its operations,
    // not again on its own. A scoped package's id starts with `@` too.
    if (key.slice(1).includes("@")) continue;
    totals[change] += 1;
  }
  return totals;
};

/** The strip that says a design is shown: what it is for, what it changes, what's wrong with it. */
export const DesignBanner = ({ diff, onClose }: { diff: SystemDiff; onClose: () => void }) => {
  if (diff.base.kind !== "design") return null;
  const { design } = diff.base;
  const totals = counts(diff);
  const problems = diff.problems ?? [];
  const nothing = totals.added + totals.changed + totals.removed === 0;
  return (
    <div className="design-banner">
      <div className="design-heading">
        <span className="chip design">Proposal, not built</span>
        <strong>{design.title}</strong>
        <span className="where">{design.file}</span>
        <span className="design-counts">
          {nothing ? (
            <span className="muted">Nothing left to build: the code matches this design.</span>
          ) : (
            <>
              <span className="plus">+{totals.added} to add</span>
              <span className="changed">•{totals.changed} to change</span>
              <span className="minus">−{totals.removed} to remove</span>
            </>
          )}
        </span>
        <div className="spacer" />
        <button type="button" onClick={onClose}>
          Close design
        </button>
      </div>
      {design.summary && <p className="design-summary">{design.summary}</p>}
      {problems.length > 0 && (
        <ul className="plain design-problems">
          {problems.map((each, index) => (
            <li key={index} className={each.level}>
              {each.level === "error" ? "Problem" : "Note"}: {each.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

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
      {diff.base.kind === "commit" ? (
        <>
          <h2>Changes since {diff.base.commit.short}</h2>
          <p className="muted">
            {diff.base.commit.subject}. Compared with the working tree, uncommitted changes
            included.
          </p>
        </>
      ) : (
        <>
          <h2>Proposed changes</h2>
          <p className="muted">
            What building <strong>{diff.base.design.title}</strong> would change in the code. Parts
            already built match the code and are not listed.
          </p>
        </>
      )}
      {diff.base.kind === "commit" && diff.baseMap.diagnostics.length > 0 && (
        <div className="notice">
          The base commit analyzed with {diff.baseMap.diagnostics.length} diagnostics, so this
          comparison may be incomplete.
        </div>
      )}
      {count === 0 && (
        <p className="muted">
          {diff.base.kind === "design"
            ? "The code matches this design."
            : "No service, table or type changed."}
        </p>
      )}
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
      {diff.base.kind === "commit" && (
        <details>
          <summary>
            {diff.files.length} file{diff.files.length === 1 ? "" : "s"} changed
          </summary>
          <ChangedFiles files={diff.files} onOpen={onOpenFile} />
        </details>
      )}
    </div>
  );
};

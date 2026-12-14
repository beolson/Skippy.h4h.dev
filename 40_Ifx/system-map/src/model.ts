/**
 * The system map: what `system-map` extracts from a workspace. `json` mode writes it as is, and
 * the UI reads it from `/api/map`. Paths are relative to `root`, with forward slashes.
 */

export const schemaVersion = 6;

/**
 * A short hash of an item's code, whitespace aside. Comparing two versions of the map, an item
 * whose fingerprint differs has changed.
 */
export type Fingerprint = string;

export type ServiceKind = "manager" | "engine" | "resource-access" | "utility";

/** A place in the source. `line` is 1-based. */
export interface Location {
  readonly file: string;
  readonly line: number;
}

/** One thing an operation does, in source order. */
export type Step =
  /** Calls an operation (or reads a member) of another service. */
  | (Location & {
      readonly type: "call";
      readonly service: string;
      readonly operation: string;
      /** The durable-workflow activity the call runs in, if any. */
      readonly label?: string;
    })
  /** Depends on a service without calling a known operation of it. */
  | (Location & { readonly type: "use"; readonly service: string; readonly label?: string })
  /** Queues a job: a call to another manager that runs later. */
  | (Location & { readonly type: "enqueue"; readonly job: string; readonly label?: string })
  /** Touches a database table. */
  | (Location & { readonly type: "resource"; readonly table: string; readonly label?: string });

export interface Operation extends Location {
  readonly name: string;
  /** The operation's declaration in the contract, as written. */
  readonly signature: string;
  /** The workspace types the signature names, to open their source. */
  readonly references: ReadonlyArray<TypeReference>;
  readonly fingerprint: Fingerprint;
}

/** A name in some source that refers to one of the workspace's own types. */
export interface TypeReference {
  readonly name: string;
  /** The `TypeSource` id. */
  readonly type: string;
}

/**
 * A type declared in the workspace (a contract class, an interface, a type alias, a `Schema`) that
 * a contract names, with its source code. Types from dependencies are not included.
 */
export interface TypeSource extends Location {
  /** The declaration's key. */
  readonly id: string;
  readonly name: string;
  readonly package: string;
  /** Every declaration of the name, in file order, with its doc comment: `Welcome` has a `const` and a `type`. */
  readonly declarations: ReadonlyArray<Location & { readonly source: string }>;
  /** The workspace types its own source names. */
  readonly references: ReadonlyArray<TypeReference>;
  readonly fingerprint: Fingerprint;
  /** Set when the source is a contract class or an implementation rather than a data type. */
  readonly role?: "contract" | "implementation";
}

export interface ImplementationOperation {
  readonly name: string;
  readonly steps: ReadonlyArray<Step>;
  /** Of the operation's code and the same-package helpers it follows. */
  readonly fingerprint: Fingerprint;
}

export interface Implementation extends Location {
  /** The exported name, such as `MessageAccessPostgres` or `DatabaseUtility.layer`. */
  readonly name: string;
  readonly package: string;
  /** `design`: one a design proposes for a new service; there is no code for it yet. */
  readonly style: "layer" | "succeed" | "workflow" | "design";
  /** Every service the implementation refers to, whether or not an operation calls it. */
  readonly dependencies: ReadonlyArray<string>;
  readonly operations: ReadonlyArray<ImplementationOperation>;
  readonly fingerprint: Fingerprint;
  /** Its code's `TypeSource` id, to open it. */
  readonly type?: string;
}

export interface Service extends Location {
  /** The contract's key, such as `@h4hkit/skippy-welcome-manager-contract/welcome-manager`. */
  readonly id: string;
  /**
   * The key's last segment, such as `welcome-manager`; for a service of a manager module, the
   * module and the service, such as `account-manager/members`.
   */
  readonly name: string;
  /**
   * Managers only: the module the service belongs to, such as `account-manager`. A manager is a
   * module of services, one for each family of use cases; a module with one service has the
   * service's own name.
   */
  readonly module?: string;
  /** The contract's class, such as `WelcomeManager`. */
  readonly className: string;
  /** The contract class's `TypeSource` id, to open its source. */
  readonly type?: string;
  readonly kind: ServiceKind;
  readonly package: string;
  readonly operations: ReadonlyArray<Operation>;
  readonly implementations: ReadonlyArray<Implementation>;
  /** Of the contract's declaration. */
  readonly fingerprint: Fingerprint;
}

export interface ClientEntry extends Location {
  /** `runtime`: `Client.runtime`; `call`: `Client.call`; `job-worker`: `Job.worker`. */
  readonly kind: "runtime" | "call" | "job-worker";
  readonly job?: string;
}

export interface Client {
  /** The package name. */
  readonly id: string;
  /** The package folder's name, such as `skippy-web`. */
  readonly name: string;
  readonly package: string;
  readonly dir: string;
  readonly entries: ReadonlyArray<ClientEntry>;
  /** The operations the client calls, and the jobs it queues. */
  readonly calls: ReadonlyArray<Step>;
  /** The implementations the client's code refers to: the ones it wires into its runtime. */
  readonly bindings: ReadonlyArray<string>;
  /** Of the files with its entries (`Client.runtime`, `Job.worker`…). */
  readonly fingerprint: Fingerprint;
}

export interface Job extends Location {
  /** The job's name, as given to `Job.make`. */
  readonly id: string;
  /** The variable that holds it, such as `DeliveryJob`. */
  readonly name: string;
  readonly package: string;
  /** Where the job runs: the `Job.worker` that handles it. */
  readonly handler?: { readonly client: string; readonly steps: ReadonlyArray<Step> };
  readonly fingerprint: Fingerprint;
}

export interface Column {
  /** The SQL name. */
  readonly name: string;
  /** The TypeScript property. */
  readonly property: string;
  /** The column builder, such as `text` or `timestamp`. */
  readonly type: string;
  readonly notNull: boolean;
  readonly primaryKey: boolean;
  readonly unique: boolean;
  readonly hasDefault: boolean;
  /** An identity column, numbered by the database: `.generatedAlwaysAsIdentity()` or `…ByDefault…`. */
  readonly identity?: true;
  readonly enumValues?: ReadonlyArray<string>;
  readonly references?: { readonly table: string; readonly column: string };
  readonly fingerprint: Fingerprint;
}

export interface Table extends Location {
  /** `<package>/<sql name>`. */
  readonly id: string;
  /** The SQL name. */
  readonly name: string;
  /** The variable that holds it. */
  readonly variable: string;
  readonly dialect: "pg" | "mysql" | "sqlite";
  /**
   * The database schema it is in: from `pgSchema("…").table(…)`, or `public` for a plain
   * `pgTable`. Empty for dialects without schemas.
   */
  readonly schema: string;
  readonly package: string;
  readonly columns: ReadonlyArray<Column>;
  readonly fingerprint: Fingerprint;
}

export interface Diagnostic {
  readonly level: "error" | "warning";
  readonly message: string;
  /** Set when the code breaks one of our rules, rather than when the analysis missed something. */
  readonly rule?: string;
  readonly file?: string;
  readonly line?: number;
}

export interface SystemMap {
  readonly schemaVersion: typeof schemaVersion;
  readonly generatedAt: string;
  /** The analyzed folder, absolute. */
  readonly root: string;
  readonly clients: ReadonlyArray<Client>;
  readonly services: ReadonlyArray<Service>;
  readonly jobs: ReadonlyArray<Job>;
  readonly schema: { readonly tables: ReadonlyArray<Table> };
  /** The source of every workspace type the contracts name. */
  readonly types: ReadonlyArray<TypeSource>;
  readonly diagnostics: ReadonlyArray<Diagnostic>;
}

// ------------------------------------------------------------------------ comparing versions

/** A commit the map can be compared with. */
export interface Commit {
  readonly sha: string;
  readonly short: string;
  readonly subject: string;
  readonly author: string;
  /** ISO 8601. */
  readonly date: string;
  /** Set on the commit where the branch left the default branch. */
  readonly branchPoint?: boolean;
}

/** The commits from HEAD back to where the branch left the default branch. */
export interface CommitList {
  readonly branch: string;
  readonly defaultBranch: string;
  readonly head: string;
  /** Whether the working tree has uncommitted changes, which compare against HEAD. */
  readonly dirty: boolean;
  /** Newest first. */
  readonly commits: ReadonlyArray<Commit>;
}

export type Change = "added" | "removed" | "changed";

/** A file that differs between the base commit and the working tree. */
export interface ChangedFile {
  /** The path now; for a deleted file, the path it had. */
  readonly path: string;
  /** The path at the base, when the file was renamed. */
  readonly from?: string;
  readonly change: Change;
  readonly added: number;
  readonly removed: number;
}

/** A design proposal: a `*.design.json` file describing changes to make. */
export interface DesignInfo {
  /** The file, relative to `root`. */
  readonly file: string;
  readonly title: string;
  readonly summary?: string;
  /** When the file was last written, in ms since the epoch. */
  readonly modified: number;
  /** Notes on items, keyed as `SystemDiff.changes` is. */
  readonly notes: Readonly<Record<string, string>>;
}

/** A design file in the designs folder. */
export interface DesignEntry {
  readonly file: string;
  readonly title: string;
  readonly summary?: string;
  readonly modified: number;
}

/** What a diff compares the code with: an earlier commit, or a proposed design. */
export type DiffBase =
  | { readonly kind: "commit"; readonly commit: Commit }
  | { readonly kind: "design"; readonly design: DesignInfo };

/**
 * What changed between two maps. `changes` holds an entry for each item that differs, keyed as
 * below; items left out are unchanged.
 *
 * - services and types: their id
 * - a contract's operations, by signature: `<service id>#<operation>`
 * - implementations: `<service id>@<implementation name>`
 * - the code of an implementation's operation: `<service id>@<implementation name>#<operation>`
 * - clients, jobs and tables: their id
 * - columns: `<table id>.<column name>`
 *
 * Calls between boxes are compared by drawing both maps.
 *
 * Compared with a commit, `baseMap` is the commit's map and the working tree's map is the other
 * side. Compared with a design, `baseMap` is the working tree's map and `map` is the map the design
 * proposes: what the code would be once the design is built.
 */
export interface SystemDiff {
  readonly base: DiffBase;
  /** The map to draw what was removed from. */
  readonly baseMap: SystemMap;
  /** For a design: the proposed map, to draw instead of the working tree's. */
  readonly map?: SystemMap;
  readonly changes: Readonly<Record<string, Change>>;
  /** The files that changed; none for a design. */
  readonly files: ReadonlyArray<ChangedFile>;
  /** For a design: what is wrong with it, such as a call to an operation that doesn't exist. */
  readonly problems?: ReadonlyArray<Diagnostic>;
}

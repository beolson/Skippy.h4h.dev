/**
 * The system map: what `system-map` extracts from a workspace. `json` mode writes it as is, and
 * the UI reads it from `/api/map`. Paths are relative to `root`, with forward slashes.
 */

export const schemaVersion = 2;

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
}

export interface ImplementationOperation {
  readonly name: string;
  readonly steps: ReadonlyArray<Step>;
}

export interface Implementation extends Location {
  /** The exported name, such as `MessageAccessPostgres` or `DatabaseUtility.layer`. */
  readonly name: string;
  readonly package: string;
  readonly style: "layer" | "succeed" | "workflow";
  /** Every service the implementation refers to, whether or not an operation calls it. */
  readonly dependencies: ReadonlyArray<string>;
  readonly operations: ReadonlyArray<ImplementationOperation>;
}

export interface Service extends Location {
  /** The contract's key, such as `@h4hkit/skippy-welcome-manager-contract/welcome-manager`. */
  readonly id: string;
  /** The key's last segment, such as `welcome-manager`. */
  readonly name: string;
  /** The contract's class, such as `WelcomeManager`. */
  readonly className: string;
  /** The contract class's `TypeSource` id, to open its source. */
  readonly type?: string;
  readonly kind: ServiceKind;
  readonly package: string;
  readonly operations: ReadonlyArray<Operation>;
  readonly implementations: ReadonlyArray<Implementation>;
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
}

export interface Job extends Location {
  /** The job's name, as given to `Job.make`. */
  readonly id: string;
  /** The variable that holds it, such as `DeliveryJob`. */
  readonly name: string;
  readonly package: string;
  /** Where the job runs: the `Job.worker` that handles it. */
  readonly handler?: { readonly client: string; readonly steps: ReadonlyArray<Step> };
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
  readonly enumValues?: ReadonlyArray<string>;
  readonly references?: { readonly table: string; readonly column: string };
}

export interface Table extends Location {
  /** `<package>/<sql name>`. */
  readonly id: string;
  /** The SQL name. */
  readonly name: string;
  /** The variable that holds it. */
  readonly variable: string;
  readonly dialect: "pg" | "mysql" | "sqlite";
  readonly package: string;
  readonly columns: ReadonlyArray<Column>;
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

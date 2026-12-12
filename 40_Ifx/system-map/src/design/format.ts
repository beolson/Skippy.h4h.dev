import { Result, Schema } from "effect";

/**
 * The format of a design file (`*.design.json`): changes proposed to the services, their contracts,
 * the calls between them and the schema, to be made before any code is written. Every item is
 * matched to the code by id: an unknown id adds the item, a known one changes it, and
 * `"remove": true` removes it. What a design leaves out stays as it is.
 *
 * A call is written as one of:
 *
 * - `<service>#<operation>`: calls an operation;
 * - `<service>`: depends on a service without calling a known operation;
 * - `job:<job id>`: queues a job;
 * - `table:<table>`: touches a table.
 *
 * A service may be named by its id or, when that is unambiguous, by its name (`message-access`);
 * a table by its id or its SQL name.
 */

export const designVersion = 1;

const notes = Schema.optionalKey(Schema.String);
const remove = Schema.optionalKey(Schema.Boolean);
const calls = Schema.optionalKey(Schema.Array(Schema.String));

export const DesignOperation = Schema.Struct({
  name: Schema.String,
  /** As written in the contract, such as `store(message: MessageRecord): Effect.Effect<void>`. */
  signature: Schema.optionalKey(Schema.String),
  /** Every call the operation makes; leave it out to keep the calls the code makes. */
  calls,
  notes,
  remove,
});

export const DesignService = Schema.Struct({
  /** The contract's key; for a new service, derived from `package` and `className` when left out. */
  id: Schema.optionalKey(Schema.String),
  className: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.Literals(["manager", "engine", "resource-access", "utility"])),
  /** The contract package. */
  package: Schema.optionalKey(Schema.String),
  operations: Schema.optionalKey(Schema.Array(DesignOperation)),
  notes,
  remove,
});

export const DesignType = Schema.Struct({
  name: Schema.String,
  package: Schema.String,
  /** Its declaration, as it would be written. */
  source: Schema.optionalKey(Schema.String),
  notes,
  remove,
});

export const DesignColumn = Schema.Struct({
  /** The SQL name. */
  name: Schema.String,
  /** The TypeScript property; the SQL name in camel case when left out. */
  property: Schema.optionalKey(Schema.String),
  /** The column builder, such as `text`, `uuid` or `timestamp`. */
  type: Schema.optionalKey(Schema.String),
  notNull: Schema.optionalKey(Schema.Boolean),
  primaryKey: Schema.optionalKey(Schema.Boolean),
  unique: Schema.optionalKey(Schema.Boolean),
  hasDefault: Schema.optionalKey(Schema.Boolean),
  enumValues: Schema.optionalKey(Schema.Array(Schema.String)),
  references: Schema.optionalKey(Schema.Struct({ table: Schema.String, column: Schema.String })),
  notes,
  remove,
});

export const DesignTable = Schema.Struct({
  /** `<package>/<sql name>`; derived from `package` and `name` when left out. */
  id: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  package: Schema.optionalKey(Schema.String),
  dialect: Schema.optionalKey(Schema.Literals(["pg", "mysql", "sqlite"])),
  /** The database schema it is in; `public` when left out of a new Postgres table. */
  schema: Schema.optionalKey(Schema.String),
  columns: Schema.optionalKey(Schema.Array(DesignColumn)),
  notes,
  remove,
});

export const DesignJob = Schema.Struct({
  /** The job's name, as given to `Job.make`. */
  id: Schema.String,
  package: Schema.optionalKey(Schema.String),
  /** Where the job runs: the client whose `Job.worker` handles it, and what that calls. */
  handler: Schema.optionalKey(
    Schema.Struct({ client: Schema.String, calls: Schema.Array(Schema.String) }),
  ),
  notes,
  remove,
});

export const DesignClient = Schema.Struct({
  /** The package name. */
  id: Schema.String,
  calls,
  notes,
  remove,
});

export const Design = Schema.Struct({
  $schema: Schema.optionalKey(Schema.String),
  designVersion: Schema.Literal(designVersion),
  title: Schema.String,
  /** Why, and what the change enables. */
  summary: Schema.optionalKey(Schema.String),
  services: Schema.optionalKey(Schema.Array(DesignService)),
  types: Schema.optionalKey(Schema.Array(DesignType)),
  tables: Schema.optionalKey(Schema.Array(DesignTable)),
  jobs: Schema.optionalKey(Schema.Array(DesignJob)),
  clients: Schema.optionalKey(Schema.Array(DesignClient)),
});

export type Design = typeof Design.Type;
export type DesignService = typeof DesignService.Type;
export type DesignOperation = typeof DesignOperation.Type;
export type DesignTable = typeof DesignTable.Type;
export type DesignColumn = typeof DesignColumn.Type;

const decode = Schema.decodeUnknownResult(Design, { errors: "all", onExcessProperty: "error" });

/** Reads a design from its JSON text: the design, or what is wrong with it. */
export const parseDesign = (
  text: string,
): { readonly design: Design } | { readonly error: string } => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { error: `Not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  const result = decode(json);
  return Result.isSuccess(result)
    ? { design: result.success }
    : { error: `Not a design: ${result.failure.message}` };
};

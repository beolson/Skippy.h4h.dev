# system-map

`40_Ifx/system-map` is a development tool that reads the code, without running it, and maps:

- every **client**, **manager**, **engine**, **ResourceAccess** and **utility**, with each contract's operations and implementations;
- each operation's **call chain**: the operations it calls, the jobs it queues and the tables it touches, in source order;
- the **database schema**, from Drizzle table definitions, with the Postgres schema each table is in.

It is exempt from the [service taxonomy](system-taxonomy.md#development-tools): it is a tool, not a service. It is self-contained, so it can be published to npm and run against any workspace built on `service-ifx`.

## Commands

| Command                                                                                  | Does                                                                                                                                                        |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `just map`                                                                               | Builds the tool and serves the diagrams on http://127.0.0.1:4310                                                                                            |
| `just map-json [out]`                                                                    | Builds the tool and writes the map as JSON (`system-map.json`)                                                                                              |
| `system-map check [--root <dir>] [--ifx <pkg>]`                                          | Fails if the code breaks [a rule](#rules); `just check` runs it                                                                                             |
| `system-map json --out <file> [--root <dir>] [--ifx <pkg>]`                              | Writes the map as JSON                                                                                                                                      |
| `system-map serve [--port 4310] [--root <dir>] [--ifx <pkg>] [--designs <dir>] [--open]` | Serves the diagrams; **Refresh** re-reads the code, and **Compare with** [compares it with a commit](#comparing-versions) or [a design](#designing-changes) |
| `just design <file>`, `system-map design <file> [--root <dir>]`                          | Lists what a [design](#designing-changes) still needs built, and its problems; fails on a problem                                                           |

`--root` defaults to the current folder. `--ifx` names the package that defines the service framework (default `@h4hkit/service-ifx`).

## The diagrams

Diagrams follow IDesign conventions: «Client» green, «Manager» yellow, «Engine» orange, «Resource Access» grey, «Utility» magenta, and a cyan cylinder for each database schema. Solid arrows are calls; dashed arrows are calls queued as jobs. Calls run down the layers.

- **Services**: every client, service and schema. A module (`account-manager/…`) starts closed, as one box; double-click to open it. Click a box to see what it calls, what calls it, and its contract and implementations.
- **Use case**: pick an operation in the sidebar to number each call in its chain, down to the tables it touches.
- **Schema**: the database, by Postgres schema, with foreign keys as arrows.
- The eye beside an item in the sidebar hides it.

The viewer in detail, and how the analysis works, are in [`40_Ifx/system-map/README.md`](../40_Ifx/system-map/README.md).

## Comparing versions

In a git repository, **Compare with**, at the top of the sidebar, lists the commits to compare the code with: from HEAD (which shows uncommitted changes) back to where the branch left the default branch. On the default branch itself, it lists the latest 30 commits. The other side of the comparison is always the working tree, uncommitted edits included, as with `git diff <commit>`.

Picking a commit marks what changed since then: **+** added, **•** changed, **−** removed.

- **Boxes**: services, clients, schemas and tables. A schema is added when every table in it was, removed when every one was, and changed when any table or column in it changed. Removed boxes are drawn faded and struck through, from the old version.
- **Calls**: new calls are green; calls that are gone are dashed red.
- **Sidebar**: the marks roll up, so a closed group still shows what changed in it: an operation's mark, its service's, and its module's (added or removed when all its services were, else changed when anything in it was). Removed services and modules are listed too; picking one of their operations shows the service as it was, since there is no use case left to trace.
- **Code**: every code window shows what changed in place, as a diff. That covers a contract (**View source**), an implementation (click its name), a table (**View code**) and a type. Removed lines are red, numbered as they were; added lines are green. **Whole file's diff** shows the file's full diff.
- **Details**: each contract operation, implementation and column has its own marker, and **Changed files** lists the files behind the item. A file opens as a unified diff, as `git diff` shows it. The use-case panel marks steps in changed files.
- **Changes** lists everything that changed, and every changed file.

## Designing changes

A design is a `*.design.json` file in a feature's folder under `10_Docs/designs`; how it is written, reviewed and closed out is in [Feature-Dev-Process.md](../Feature-Dev-Process.md). **Compare with** lists the designs under **Proposed designs**. Picking one draws the map as it would be once the design is built, marked as a comparison is: **+** added, **•** changed, **−** removed. Added boxes have a dashed outline. A banner gives the design's title and summary, counts what it adds, changes and removes, and lists its problems. The details panel shows the design's notes. The view reloads within 2 seconds of the file changing.

The comparison is always with the code as it is now. A part already built matches the code and drops out. **"Nothing left to build"** means the code matches the design. `just design <file>` prints the same list, and exits non-zero while the design has errors.

### The format

```jsonc
{
  "designVersion": 1,
  "title": "Read receipts",
  "summary": "Why, and what it enables.",
  "services": [
    {
      "className": "ReceiptManager",
      "kind": "manager", // manager | engine | resource-access | utility
      "package": "@h4hkit/skippy-receipt-manager-contract", // id: <package>/<kebab className>; ReceiptManagerAudits → <package>/receipt-manager/audits
      "notes": "Shown in the details panel.",
      "operations": [
        {
          "name": "confirm",
          "signature": "confirm(messageId: string): Effect.Effect<Receipt, ReceiptRejected>",
          "calls": ["receipt-engine#judge", "message-access#storeReceipt"],
        },
      ],
    },
    {
      "id": "@h4hkit/skippy-message-access-contract/message-access",
      "operations": [{ "name": "markDelivered", "remove": true }],
    },
  ],
  "types": [
    {
      "name": "Receipt",
      "package": "…",
      "source": "export class Receipt extends Schema.Class<Receipt>(\"Receipt\")({ … }) {}",
    },
  ],
  "tables": [
    {
      "name": "receipts",
      "package": "@h4hkit/skippy-message-access-postgres", // id: <package>/<name>
      "schema": "message", // optional: the Postgres schema; "public" if left out
      "columns": [
        {
          "name": "message_id",
          "type": "text",
          "primaryKey": true,
          "references": { "table": "messages", "column": "id" },
        },
      ],
    },
  ],
  "jobs": [
    {
      "id": "receipt",
      "package": "…",
      "handler": { "client": "@h4hkit/skippy-worker", "calls": ["receipt-manager#confirm"] },
    },
  ],
  "clients": [
    { "id": "@h4hkit/skippy-web", "calls": ["welcome-manager#greet", "receipt-manager#confirm"] },
  ],
}
```

Every item can have `notes`.

How a design is applied to the code:

- **Matching.** Each item is matched to the code by id. An unknown id adds the item, a known one changes the fields given, and `"remove": true` removes it. Operations are matched within their service by name, and columns within their table by name. Anything the design doesn't mention stays as it is.
- **Calls** are written as `<service>#<operation>`, `<service>` (a dependency with no known operation), `job:<id>` or `table:<table>`. A service can be named by its id, or by its name (`message-access`) when that is unambiguous. A table can be named by its id or its SQL name.
- An operation's `calls` lists **every** call it makes. The calls are applied to each implementation: those not listed are removed, and new ones are added. Leave `calls` out to keep the calls the code makes. A new service gets one implementation, `<ClassName> (proposed)`.
- **Restating isn't changing.** A signature, column or type source that matches the code, whitespace aside, is not marked. Neither are calls that match the code's, in any order.
- **Problems.** Mistakes are reported as the design's problems: a call to an operation that doesn't exist, removing something that isn't there, a new item missing a field it needs, or an unknown key in the file. Calls to something the design removes are dropped, with a note.

`--designs` names the folder, relative to `--root` (default `designs`). `just map` passes `10_Docs/designs`.

## Rules

`system-map check` (in `just check`) reports the rules the compiler can't enforce, because they need every package at once. Each rule is described where it is defined:

- **`service-package-exports`**: [what a service package exports](system-taxonomy.md#what-a-service-package-exports).
- **`service-module`**: a contract package declares one service, or one [module](system-taxonomy.md#a-resourceaccess-module)'s services, each named.
- **`resource-access-schema`**: a ResourceAccess's tables are in its own schema ([persistence.md](persistence.md#tables-and-migrations)). A design's proposed tables aren't checked until they are built.
- **`table-key`**, **`table-audit`**, **`table-foreign-key`**: the [table conventions](persistence.md#table-conventions).

They aren't oxlint rules because oxlint looks at one file at a time and can't tell what a re-exported name is; `check` resolves each one through the compiler.

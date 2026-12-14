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

Diagrams follow IDesign conventions: «Client» green, «Manager» yellow, «Engine» orange, «Resource Access» grey, «Utility» magenta and «Schema» cyan cylinders, one for each database schema. Solid arrows are calls; dashed arrows are queued calls through the queue utility. Arrows are routed by [libavoid](https://www.adaptagrams.org/documentation/libavoid.html) (through `libavoid-js`, compiled to WebAssembly): they run at right angles around every box, are spread apart where they would share a line, and detour to avoid crossing where that is cheap. Calls run down the layers, bottom to top; calls to a utility enter its left side. Drag a box and its arrows are routed again. Arrows carry no labels until you select something: a selected box's arrows are named with the operations they call (in the Schema tab, a selected table's or schema's foreign keys), and a use case's with its numbered calls. Utilities are stacked in the order of their callers, so their calls cross as few others as possible.

A manager is a **module** of services, one for each family of use cases. A module with several services (`account-manager/members`, `account-manager/session`…) starts **closed**: one stacked box, «Manager» Account Manager, that takes all its services' calls, so each box it calls or is called by gets one arrow (solid for direct calls, dashed for queued ones) and the calls between its own services aren't drawn. The chevrons button in its corner, or a double-click, opens it; the same button in an open module's head, or a double-click on its frame, closes it again; the diagram refits each time. Open, it is drawn as a frame, «Manager» Account Manager, around a box for each service (Members, Session…), in the managers' row; the frame is as wide as its services. Calls enter and leave the service's own box. A module with one service is a plain box. Drag a frame and its services go with it; a service dragged past the frame's edge takes the edge with it. A ResourceAccess may be a module too: «Resource Access» Calendar Access frames Provider, Schedule and Events in the accesses' row.

The viewer is laid out like shadcn's [sidebar-02](https://ui.shadcn.com/blocks/sidebar#sidebar-02) block, built from shadcn components on [UI SDK](https://ui-sdk.dev) primitives and Tailwind, with the diagram in React Flow. The **sidebar** on the left has the **Compare with** switcher at its top, the **Services** and **Schema** views, a search box, and the services by layer: **Clients**, **Managers**, **Engines**, **Resource Access**, **Utilities** and **Schemas**, each heading with a swatch of its boxes' color on the diagram. Each module, or service in none, is a collapsible group listing its operations, all closed to start; a client's group lists the operations it calls. Whatever is selected, on the diagram or in the list, opens the group it is in, and picking a service or an operation in the list opens its module on the diagram. Last come the **Schemas**, each a group listing its tables: clicking a table shows it in the Schema view. Clients and schemas have an eye too. ⌘B or Ctrl+B, or the button at the left of the header, hides it. The **header** gives a breadcrumb of where you are (Services › Account Manager › Members › add) with links back up, the diagnostics count, **Refresh** and **Open JSON**. The **inspector** on the right opens only when it has something to show: what is selected, a use case, the changes or the diagnostics. The diagram refits when it, or the sidebar, opens or closes.

- **Services**: every client, service and database schema. A schema stands for the tables in it; a use case's arrows still name the table each call touches, and clicking a schema lists its tables, each a link to it in the Schema tab. Engines stand beside the managers, utilities in a column on the right. Click a box to highlight what it calls and what calls it, and to see its contract and implementations (a module's service links to its module); click a module's frame to list its services and their use cases; an implementation's name opens its code. The types a contract names (`Welcome`, `InvalidName`…) are links: each opens its source in a window, where the types it names are links too. **View source** opens the whole contract.
- **Use case**: pick an operation in the sidebar, listed by module and service (Account Manager › Members › add, invite…): a manager's, or any other service's (User Access › Accounts › list traces down to its tables), or one a client calls; the search box narrows the list. The diagram stays as it is: the boxes the use case involves light up, the rest fade, and each call it makes is numbered on its arrow in call order (`1 format`, `2 punctuate`, `5 enqueue delivery`, `5.1 deliver`…). One step up, whatever calls the operation lights up too, with an arrow named after it: the client that starts a manager's use case, the manager that calls an access's operation, or the queue that runs a job. The panel lists what calls the operation and each step of the chain, with their files and lines. Where a contract has several implementations, the chain follows all of them; choose one to see just its path. **Clear** goes back to the plain diagram; so does the breadcrumb's first step.
- **Hiding**: the eye beside a client's, module's, service's or schema's name in the sidebar leaves it out (a client with its calls), with all its services and the clients that call only them. With the queue utility left out, a call one manager queues for another is drawn as a dashed arrow straight between them.
- **Schema**: the database. Each schema starts **closed**, as one box with the ResourceAccess that owns it and its tables' names, and each table closed, as its name alone. The chevrons button, or a double-click, opens a schema into a frame around its tables, and a table to its columns, keys, defaults and enums; the same button closes them again. Foreign keys are arrows between the boxes drawn: one for each key between two tables, and one for all the keys between a table and a closed schema, or two closed schemas. A table dragged past its frame's edge takes the edge with it: the frame grows. Click a table to see its direct relationships: its foreign keys, both ways, light up with the boxes at their other ends, and everything else fades. The sidebar lists each schema's tables, with an eye on each schema and each table to leave it out; clicking a table opens it, and its schema, on the diagram.

**Open JSON…** loads a file written by `system-map json`.

## Comparing versions

In a git repository, **Compare with**, at the top of the sidebar, lists the commits to compare the code with: from HEAD (which shows uncommitted changes) back to where the branch left the default branch. On the default branch itself, it lists the latest 30 commits. The other side of the comparison is always the working tree, uncommitted edits included, as with `git diff <commit>`.

Picking a commit marks what changed since then: **+** added, **•** changed, **−** removed.

- **Boxes**: services, clients, schemas and tables. A schema is added when every table in it was, removed when every one was, and changed when any table or column in it changed. Removed boxes are drawn faded and struck through, from the old version.
- **Calls**: new calls are green; calls that are gone are dashed red.
- **Sidebar**: the marks roll up, so a closed group still shows what changed in it: an operation's mark, its service's, and its module's (added or removed when all its services were, else changed when anything in it was). Removed services and modules are listed too; picking one of their operations shows the service as it was, since there is no use case left to trace.
- **Code**: every code window shows what changed in place, as a diff. That covers a contract (**View source**), an implementation (click its name), a table (**View code**) and a type. Removed lines are red, numbered as they were; added lines are green. **Whole file's diff** shows the file's full diff.
- **Details**: each contract operation, implementation and column has its own marker, and **Changed files** lists the files behind the item. A file opens as a unified diff, as `git diff` shows it. The use-case panel marks steps in changed files.
- **Changes** lists everything that changed, and every changed file.

How it works: `git archive` extracts the commit into a temporary folder, without touching `.git`. That copy is analyzed with today's dependencies, linked in by package name. The two maps are then compared by id. Each item carries a fingerprint of its code, its whitespace aside, so an edit inside an operation counts even when its calls stay the same. An operation's fingerprint includes the same-package helpers it follows.

Limits:

- Files git ignores, such as generated route trees, are not in the commit's copy.
- A package that no longer exists has no dependencies to link, so it analyzes with diagnostics. The **Changes** panel says so.
- Snapshots are deleted when the server stops.

## Designing changes

A **design** proposes changes to the services, their contracts, the calls between them and the schema, before any code is written. It doesn't cover how an operation does its work. An agent writes the design as a `*.design.json` file in the feature's folder under [`10_Docs/designs`](designs/README.md), beside its requirements; the map finds designs at any depth there. The user reviews it in the system map, and the two refine it together. The agent then implements it. The design is committed with the work, as its spec, and deleted when the feature is closed out ([Feature-Dev-Process.md](../Feature-Dev-Process.md)).

**Compare with** lists the designs under **Proposed designs**. Picking one draws the map as it would be once the design is built, marked as a comparison is: **+** added, **•** changed, **−** removed. Added boxes have a dashed outline, because they aren't built yet. A banner gives the design's title and summary, counts what it adds, changes and removes, and lists its problems. The details panel shows the design's notes on each item, and for a changed operation its old signature. A type the design adds or changes opens as a diff. The view reloads within 2 seconds of the file changing.

The comparison is always with the code as it is now. A part already built matches the code and drops out. **"Nothing left to build"** means the code matches the design. `just design <file>` prints the same list, so an agent can check its progress, and exits non-zero while the design has errors.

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

`system-map check` reports the rules the compiler can't enforce, because they need every package at once:

- **`service-package-exports`**: a service package exports only its service. A contract package's entry exports the contract and the types, `Schema`s, errors and jobs in its signatures (plus an optional `./testing` export); an implementation package's entry exports its implementations; a base package's entry exports its base class. Functions, other constants, `export *` and default exports are reported. See [what a service package exports](system-taxonomy.md#what-a-service-package-exports).
- **`service-module`**: a contract package declares one service, unless they are the services of one module: a manager's (`…/account-manager/members`, `…/account-manager/links`) or a ResourceAccess's (`…/calendar-access/events`). A module of several services names each one, so none is named after the module alone. See [managers](system-taxonomy.md#managers) and [a ResourceAccess module](system-taxonomy.md#a-resourceaccess-module).
- **`resource-access-schema`**: a ResourceAccess keeps its Postgres tables in one schema, named after its prefix (`message-access` → `message`); a module's services share their module's (`calendar-access/events` → `calendar`). A table in `public` (a plain `pgTable`), in another schema, or in a package that implements no ResourceAccess (through a layer or a `<Kind>.Base` class) is reported. A design's proposed tables aren't checked until they are built. A reference table (another access's table, declared in its schema with only its primary key, so a foreign key can name it) isn't the package's: it isn't reported or drawn, and its foreign keys lead to the real table.

They aren't oxlint rules because oxlint looks at one file at a time and can't tell what a re-exported name is; `check` resolves each one through the compiler.

## How it works

It uses the TypeScript 7 compiler API (`typescript/unstable/sync`) to open every `tsconfig.json` under the root and resolve each identifier to its declaration. That API is unstable, so every use of it is in `src/analyze/ts.ts`.

- A **contract** is a class declared with `Manager.Contract`, `Engine.Contract`, `ResourceAccess.Contract` or `Utility.Contract`; its operations are the members of its shape.
- An **implementation** is a `<Kind>.layer`, `.succeed` or `Manager.workflow` call. Each operation's code is the matching property of the object it builds; for a workflow, that plus the workflow body. Calls made inside an `Activity.make` are labelled with the activity's name.
- When the layer builds a class instance (`new GoogleCalendar(…)`), each operation's code is the class's member of that name, or the nearest one up the classes it extends. In that code, `this.x` means the most derived `x` and `super.x` the one above; a constructor parameter property means the argument the layer passes for it, through any `super(…)` calls. A class declared with `<Kind>.Base(contract)` is a **base class**, which its package may export.
- A **table** is a Drizzle `pgTable`/`mysqlTable`/`sqliteTable` call, or a `table` call on a `pgSchema("…")` (assigned to a variable or inline), which puts it in that schema.
- A **step** is a reference to a contract operation (`formatting.format(…)`, `{ drizzle } = yield* DatabaseUtility`), a `yield* SomeJob.Client` used to enqueue, or a Drizzle table. Helpers declared in the same package are followed, and, for a class-based implementation, those in the packages of the classes it extends. So is a method called on an object the implementation holds (`this.store.append(…)`, `store.findAccount(…)`), when its class is declared in one of those packages, and, inside it, `this.x` means that object's member.
- A **client** is a package that calls `Client.runtime`, `Client.call` or `Job.worker`. A `Job.worker` handler is where a job's chain continues.
- Test files (`*.test.ts`, `*.spec.ts`) and folders named `node_modules`, `dist` or `__fixtures__` are skipped.

Its integration test (`test/workspace.test.ts`) analyzes the welcome sample in `test/__fixtures__/sample`, a complete small system that is never run. Its packages are pnpm workspace members only so their imports resolve.

What it can't see is reported under **diagnostics**. It does not follow calls made dynamically (through a variable holding a different service, for example) or helpers imported from another package.

## Building and publishing

`vp -C 40_Ifx/system-map run build` builds the UI (`40_Ifx/system-map-ui`) and the CLI, and copies the UI into `dist/ui`. The package's `bin` is `system-map` → `dist/cli.mjs`; everything except `typescript` (which ships its native compiler) is bundled. Both packages are `private` until we publish. Before publishing, note that `libavoid-js` is LGPL-2.1: the build ships its WebAssembly unmodified as a separate file (`dist/ui/assets/libavoid-*.wasm`), which keeps that simple, but its license and notice must ship with it.

The JSON format is defined in `src/model.ts` (`schemaVersion: 6`); the design format in `src/design/format.ts`. `types` holds the source of every workspace type a contract names; types from dependencies, and the framework's own, are left out.

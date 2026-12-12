# system-map

`40_Ifx/system-map` is a development tool that reads the code, without running it, and maps:

- every **client**, **manager**, **engine**, **ResourceAccess** and **utility**, with each contract's operations and implementations;
- each operation's **call chain**: the operations it calls, the jobs it queues and the tables it touches, in source order;
- the **database schema**, from Drizzle table definitions.

It is exempt from the [service taxonomy](system-taxonomy.md#development-tools): it is a tool, not a service. It is self-contained, so it can be published to npm and run against any workspace built on `service-ifx`.

## Commands

| Command                                                                | Does                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `just map`                                                             | Builds the tool and serves the diagrams on http://127.0.0.1:4310                                                          |
| `just map-json [out]`                                                  | Builds the tool and writes the map as JSON (`system-map.json`)                                                            |
| `system-map check [--root <dir>] [--ifx <pkg>]`                        | Fails if the code breaks [a rule](#rules); `just check` runs it                                                           |
| `system-map json --out <file> [--root <dir>] [--ifx <pkg>]`            | Writes the map as JSON                                                                                                    |
| `system-map serve [--port 4310] [--root <dir>] [--ifx <pkg>] [--open]` | Serves the diagrams; **Refresh** re-reads the code, and **Compare with** [compares it with a commit](#comparing-versions) |

`--root` defaults to the current folder. `--ifx` names the package that defines the service framework (default `@h4hkit/service-ifx`).

## The diagrams

Diagrams follow IDesign conventions: «Client» green, «Manager» yellow, «Engine» orange, «Resource Access» grey, «Utility» magenta and «Resource» cyan cylinders. Solid arrows are calls; dashed arrows are queued calls through the queue utility.

- **Services**: every client, service and table. Engines stand beside the managers, utilities in a column on the right. Click a box to highlight what it calls and what calls it, and to see its contract and implementations; an implementation's name opens its code. The types a contract names (`Welcome`, `InvalidName`…) are links: each opens its source in a window, where the types it names are links too. **View source** opens the whole contract.
- **Use case**: pick one of a manager's operations. The diagram stays as it is: the boxes the use case involves light up, the rest fade, and each call it makes is numbered on its arrow in call order (`1 format`, `2 punctuate`, `5 enqueue delivery`, `5.1 deliver`…). The panel lists each step with its file and line. Where a contract has several implementations, the chain follows all of them; choose one to see just its path. **Clear** goes back to the plain diagram.
- **View** options: untick **Show utilities** to leave utilities out; a call one manager queues for another is then drawn as a dashed arrow straight between them. Untick a manager to leave it out, with the clients that call only it.
- **Schema**: each table with its columns, keys, defaults and enums, and foreign keys between tables.

**Open JSON…** loads a file written by `system-map json`.

## Comparing versions

In a git repository, **Compare with** in the header lists the commits to compare the code with: from HEAD (which shows uncommitted changes) back to where the branch left the default branch. On the default branch itself, it lists the latest 30 commits. The other side of the comparison is always the working tree, uncommitted edits included, as with `git diff <commit>`.

Picking a commit marks what changed since then: **+** added, **•** changed, **−** removed.

- **Boxes**: services, clients and tables. Removed boxes are drawn faded and struck through, from the old version.
- **Calls**: new calls are green; calls that are gone are dashed red.
- **Code**: every code window shows what changed in place, as a diff. That covers a contract (**View source**), an implementation (click its name), a table (**View code**) and a type. Removed lines are red, numbered as they were; added lines are green. **Whole file's diff** shows the file's full diff.
- **Details**: each contract operation, implementation and column has its own marker, and **Changed files** lists the files behind the item. A file opens as a unified diff, as `git diff` shows it. The use-case panel marks steps in changed files.
- **Changes** lists everything that changed, and every changed file.

How it works: `git archive` extracts the commit into a temporary folder, without touching `.git`. That copy is analyzed with today's dependencies, linked in by package name. The two maps are then compared by id. Each item carries a fingerprint of its code, its whitespace aside, so an edit inside an operation counts even when its calls stay the same. An operation's fingerprint includes the same-package helpers it follows.

Limits:

- Files git ignores, such as generated route trees, are not in the commit's copy.
- A package that no longer exists has no dependencies to link, so it analyzes with diagnostics. The **Changes** panel says so.
- Snapshots are deleted when the server stops.

## Rules

`system-map check` reports the rules the compiler can't enforce, because they need every package at once. Today there is one:

- **`service-package-exports`**: a service package exports only its service. A contract package's entry exports the contract and the types, `Schema`s, errors and jobs in its signatures (plus an optional `./testing` export); an implementation package's entry exports its implementations. Functions, other constants, `export *` and default exports are reported. See [what a service package exports](system-taxonomy.md#what-a-service-package-exports).

It isn't an oxlint rule because oxlint looks at one file at a time and can't tell what a re-exported name is; `check` resolves each one through the compiler.

## How it works

It uses the TypeScript 7 compiler API (`typescript/unstable/sync`) to open every `tsconfig.json` under the root and resolve each identifier to its declaration. That API is unstable, so every use of it is in `src/analyze/ts.ts`.

- A **contract** is a class declared with `Manager.Contract`, `Engine.Contract`, `ResourceAccess.Contract` or `Utility.Contract`; its operations are the members of its shape.
- An **implementation** is a `<Kind>.layer`, `.succeed` or `Manager.workflow` call. Each operation's code is the matching property of the object it builds; for a workflow, that plus the workflow body. Calls made inside an `Activity.make` are labelled with the activity's name.
- A **step** is a reference to a contract operation (`formatting.format(…)`, `{ drizzle } = yield* DatabaseUtility`), a `yield* SomeJob.Client` used to enqueue, or a Drizzle table. Helpers declared in the same package are followed.
- A **client** is a package that calls `Client.runtime`, `Client.call` or `Job.worker`. A `Job.worker` handler is where a job's chain continues.
- Test files (`*.test.ts`, `*.spec.ts`) and folders named `node_modules`, `dist` or `__fixtures__` are skipped.

What it can't see is reported under **diagnostics**. It does not follow calls made dynamically (through a variable holding a different service, for example) or helpers imported from another package.

## Building and publishing

`vp -C 40_Ifx/system-map run build` builds the UI (`40_Ifx/system-map-ui`) and the CLI, and copies the UI into `dist/ui`. The package's `bin` is `system-map` → `dist/cli.mjs`; everything except `typescript` (which ships its native compiler) is bundled. Both packages are `private` until we publish.

The JSON format is defined in `src/model.ts` (`schemaVersion: 3`). `types` holds the source of every workspace type a contract names; types from dependencies, and the framework's own, are left out.

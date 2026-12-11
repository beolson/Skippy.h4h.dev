# service-map

`40_Ifx/service-map` is a development tool that reads the code, without running it, and maps:

- every **client**, **manager**, **engine**, **ResourceAccess** and **utility**, with each contract's operations and implementations;
- each operation's **call chain**: the operations it calls, the jobs it queues and the tables it touches, in source order;
- the **database schema**, from Drizzle table definitions.

It is exempt from the [service taxonomy](system-taxonomy.md#development-tools): it is a tool, not a service. It is self-contained, so it can be published to npm and run against any workspace built on `service-ifx`.

## Commands

| Command                                                                 | Does                                                             |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `just map`                                                              | Builds the tool and serves the diagrams on http://127.0.0.1:4310 |
| `just map-json [out]`                                                   | Builds the tool and writes the map as JSON (`service-map.json`)  |
| `service-map json --out <file> [--root <dir>] [--ifx <pkg>]`            | Writes the map as JSON                                           |
| `service-map serve [--port 4310] [--root <dir>] [--ifx <pkg>] [--open]` | Serves the diagrams; **Refresh** in the page re-reads the code   |

`--root` defaults to the current folder. `--ifx` names the package that defines the service framework (default `@h4hkit/service-ifx`).

## The diagrams

Diagrams follow IDesign conventions: «Client» green, «Manager» yellow, «Engine» orange, «Resource Access» grey, «Utility» magenta and «Resource» cyan cylinders. Solid arrows are calls; dashed arrows are queued calls through the queue utility.

- **Services**: every client, service and table. Engines stand beside the managers, utilities in a column on the right. Click a box to highlight what it calls and what calls it, and to see its operations, implementations and the apps that wire them.
- **Use case**: click a manager and pick one of its operations. The diagram shows only that operation's call chain, numbered in call order (`1 format`, `1.1 punctuate`, `4 enqueue delivery`, `4.1 deliver`…), and the panel lists each step with its file and line. Where a contract has several implementations, the chain follows all of them; choose one to see just its path.
- **Schema**: each table with its columns, keys, defaults and enums, and foreign keys between tables.

**Open JSON…** loads a file written by `service-map json`.

## How it works

It uses the TypeScript 7 compiler API (`typescript/unstable/sync`) to open every `tsconfig.json` under the root and resolve each identifier to its declaration. That API is unstable, so every use of it is in `src/analyze/ts.ts`.

- A **contract** is a class declared with `Manager.Contract`, `Engine.Contract`, `ResourceAccess.Contract` or `Utility.Contract`; its operations are the members of its shape.
- An **implementation** is a `<Kind>.layer`, `.succeed` or `Manager.workflow` call. Each operation's code is the matching property of the object it builds; for a workflow, that plus the workflow body. Calls made inside an `Activity.make` are labelled with the activity's name.
- A **step** is a reference to a contract operation (`formatting.format(…)`, `{ drizzle } = yield* DatabaseUtility`), a `yield* SomeJob.Client` used to enqueue, or a Drizzle table. Helpers declared in the same package are followed.
- A **client** is a package that calls `Client.runtime`, `Client.call` or `Job.worker`. A `Job.worker` handler is where a job's chain continues.
- Test files (`*.test.ts`, `*.spec.ts`) and folders named `node_modules`, `dist` or `__fixtures__` are skipped.

What it can't see is reported under **diagnostics**. It does not follow calls made dynamically (through a variable holding a different service, for example) or helpers imported from another package.

## Building and publishing

`vp -C 40_Ifx/service-map run build` builds the UI (`40_Ifx/service-map-ui`) and the CLI, and copies the UI into `dist/ui`. The package's `bin` is `service-map` → `dist/cli.mjs`; everything except `typescript` (which ships its native compiler) is bundled. Both packages are `private` until we publish.

The JSON format is defined in `src/model.ts` (`schemaVersion: 1`).

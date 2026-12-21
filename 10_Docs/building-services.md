# Building services

How to add a service, from an empty folder to a running app. The [system design rules](../.agents/skills/system-design-rules/SKILL.md) say _what_ goes where and why; this page says _how_ to build it. Read the rules first, with the [guidelines](System_Design_Guidelines/) for Skippy itself.

The examples use the [welcome sample](../.agents/skills/system-design-rules/references/packages.md#the-welcome-sample) (`WelcomeManager`, shown here as one service rather than its module of two). They are examples, not services in this repo.

## The order of work

1. **Design.** Decide which services change, their contracts, the calls between them and any tables. For anything beyond a one-operation change, write a design and review it with the user in `just map` first ([Feature-Dev-Process.md](../Feature-Dev-Process.md)).
2. **Contracts** first: the contract packages, their data types and errors.
3. **Implementations**, each with tests against stubs of what it calls.
4. **Wiring:** each app that uses a service picks its implementations.
5. **Startup:** a ResourceAccess with storage adds its migration step to `StartupManager`.
6. **Verify:** `just ci`, then `just uat` when an app changed. `just design <file>` should say **nothing left to build**.

## The packages today

The infrastructure every system needs, the shared household calendar ([features/calendar/README.md](features/calendar/README.md)), groceries and meals ([features/groceries-and-meals/README.md](features/groceries-and-meals/README.md)), and todos ([features/todos/](features/todos/)):

| Package                                          | What it is                                                                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `10-skippy-startup-manager-contract`, `…`        | `StartupManager`: the startup steps, run by `skippy startup` before the apps start                                        |
| `10-skippy-account-manager-contract`, `…`        | `AccountManager`: `members`, the accounts they `links`, and sign-in (`session`)                                           |
| `10-skippy-calendar-manager-contract`, `…`       | `CalendarManager`: which `calendars` sync, the shared calendar's `events`, and `sync` (a durable workflow, in the worker) |
| `10-skippy-kitchen-manager-contract`, `…`        | `KitchenManager`: the grocery `list`, the `stores`, `recipes` and the meal `plan`                                         |
| `10-skippy-todo-manager-contract`, `…`           | `TodoManager`: `todos` and suggestions, `lists`, `rewards` and balances, and `repeats` (on the worker's timer)            |
| `30-skippy-user-access-contract`, `-postgres`    | `UserAccess`: a module of `members`, `accounts` and `credentials`, in `user.*`                                            |
| `30-skippy-calendar-access-contract`             | `CalendarAccess`: a module of `provider`, `schedule` and `events`                                                         |
| `30-skippy-calendar-access-postgres`             | `calendar.*`: the schedule, the events, and the providers' base class                                                     |
| `30-skippy-calendar-access-google`, `-apple`     | The providers: Google's REST API and iCloud's CalDAV                                                                      |
| `30-skippy-kitchen-access-contract`, `-postgres` | `KitchenAccess`: a module of `groceries`, `recipes` and `meals`, in `kitchen.*`                                           |
| `30-skippy-todo-access-contract`, `-postgres`    | `TodoAccess`: a module of `todos`, `lists` and the `ledger`, in `todo.*`                                                  |
| `40-skippy-database-utility-contract`            | `DatabaseUtility`: the Postgres database, through Drizzle                                                                 |
| `40-skippy-database-utility-postgres`            | `DatabaseUtilityPostgres`: opens the app's connection pool from `DB_URI`                                                  |
| `40-skippy-queue-utility-contract`               | `QueueUtility`: durable queues, which jobs run on                                                                         |
| `40-skippy-queue-utility-postgres`               | `QueueUtilityPostgres`: the queues in Postgres                                                                            |
| `40-skippy-storage-utility-contract`             | `StorageUtility`: files by key, such as photos                                                                            |
| `40-skippy-storage-utility-s3`                   | `StorageUtilityS3`: an S3 bucket (Garage), from the `S3_*` settings                                                       |

`skippy-web` calls `AccountManager`'s, `CalendarManager`'s, `KitchenManager`'s and `TodoManager`'s services from its server functions (`src/server/functions.ts`, `src/server/kitchen.ts`, `src/server/todos.ts`), `skippy-worker` runs `CalendarManager`'s `sync`, on a timer and for its job, and `TodoManager`'s `repeats` on the same timer (`src/worker.ts`), and `skippy-cli` runs `StartupManager`. [SystemSetup.md](../SystemSetup.md) lists the secrets they need.

## A new package

Each service is two packages or more: its contract, and one per implementation. Name them by [the naming rules](../.agents/skills/system-design-rules/SKILL.md#naming): folder `30_Packages/<n>-skippy-<name>[-contract|-<backend>]`, package `@h4hkit/skippy-<name>[-contract|-<backend>]`, with `<n>` `10` for a manager, `20` an engine, `30` a ResourceAccess and `40` a utility.

```text
30_Packages/10-skippy-welcome-manager-contract/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts              exports the contract, its types and errors, its jobs
    └── welcome-manager.ts
30_Packages/10-skippy-welcome-manager/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts              exports the implementation
    ├── welcome-manager-live.ts
    └── welcome-manager-live.test.ts
```

A contract package's `package.json`:

```json
{
  "name": "@h4hkit/skippy-welcome-manager-contract",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "dependencies": {
    "@h4hkit/service-ifx": "workspace:*",
    "effect": "catalog:"
  },
  "devDependencies": {
    "@types/node": "catalog:",
    "typescript": "catalog:"
  }
}
```

An implementation package adds a test script, `vite-plus` and the contracts it uses: its own, and those of every service it calls. **Never another implementation package**, not even in tests: stub what you call instead.

```json
{
  "name": "@h4hkit/skippy-welcome-manager",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "test": "vp test run"
  },
  "dependencies": {
    "@h4hkit/service-ifx": "workspace:*",
    "@h4hkit/skippy-formatting-engine-contract": "workspace:*",
    "@h4hkit/skippy-message-access-contract": "workspace:*",
    "@h4hkit/skippy-welcome-manager-contract": "workspace:*",
    "effect": "catalog:"
  },
  "devDependencies": {
    "@types/node": "catalog:",
    "typescript": "catalog:",
    "vite-plus": "catalog:"
  }
}
```

Every package uses the same `tsconfig.json`; copy it from any package in `30_Packages`. Add third-party libraries to the `catalog` in `pnpm-workspace.yaml` and refer to them as `"catalog:"`. Only a utility may depend on one (see [the layers](../.agents/skills/system-design-rules/SKILL.md#the-layers)). Run `vp install` after adding or changing a package.

`src/index.ts` exports the service and nothing else ([what a service package exports](../.agents/skills/system-design-rules/references/packages.md#what-a-service-package-exports)):

```ts
export { InvalidName, Welcome, WelcomeManager, WelcomeUnavailable } from "./welcome-manager";
```

## The contract

A contract declares the operations, and owns the data types and errors in their signatures:

```ts
import { Manager } from "@h4hkit/service-ifx";
import { type Effect, Schema } from "effect";

export const Welcome = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  message: Schema.String,
  status: Schema.Literals(["pending", "delivered"]),
});
export type Welcome = typeof Welcome.Type;

/** The name can't be welcomed. `reason` is safe to show to the user. */
export class InvalidName extends Schema.TaggedError<InvalidName>()("InvalidName", {
  name: Schema.String,
  reason: Schema.String,
}) {}

/** Something the manager relies on failed. `cause` is for logs and traces only. */
export class WelcomeUnavailable extends Schema.TaggedError<WelcomeUnavailable>()(
  "WelcomeUnavailable",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}

/** Welcomes people, now or later. */
export class WelcomeManager extends Manager.Contract<
  WelcomeManager,
  {
    greet(name: string): Effect.Effect<string, InvalidName>;
    welcomeLater(name: string): Effect.Effect<Welcome, InvalidName | WelcomeUnavailable>;
    recent(): Effect.Effect<ReadonlyArray<Welcome>, WelcomeUnavailable>;
  }
>()("@h4hkit/skippy-welcome-manager-contract/welcome-manager") {}
```

- The key is `<package>/<service-name>`, and the service name follows [the naming rules](../.agents/skills/system-design-rules/SKILL.md#naming). The compiler rejects most bad names.
- A manager is a module of services, one per family of use cases (see [a manager module](#a-manager-module)); this one has a single service, so it is named after the module.
- Use `Engine.Contract`, `ResourceAccess.Contract` or `Utility.Contract` for the other kinds.
- Every operation returns `Effect.Effect<A, E>` and requires nothing.
- Errors are `Schema.TaggedError`s. Split them by what the caller does about them: an **expected** failure the caller handles (`InvalidName`, with a reason fit to show), and an **unavailable** one wrapping whatever failed below (`WelcomeUnavailable`, with the original as `cause`).
- Data that crosses the contract is a `Schema`, so it can be validated, encoded for a job and shown in the system map.
- A ResourceAccess contract speaks in atomic business verbs (`store`, `markDelivered`, `listRecent`), and one with storage has `migrate(): Effect.Effect<void, …Error>`.

### A manager module

When a manager runs more than one family of use cases, give each family its own service, declared together in the module's contract package. Each method is one use case, with its own arguments, result and errors; a method never takes a command union that hides several:

```ts
/** The household's members. Every change needs an active manager. */
export class AccountManagerMembers extends Manager.Contract<
  AccountManagerMembers,
  {
    list(): Effect.Effect<ReadonlyArray<Member>>;
    add(actorId: number, member: NewMember): Effect.Effect<Member, MemberRejected>;
    invite(actorId: number, memberId: number, email: string): Effect.Effect<Member, MemberRejected>;
    remove(
      actorId: number,
      memberId: number,
      events: RemovedEvents,
    ): Effect.Effect<Member, MemberRejected>;
  }
>()("@h4hkit/skippy-account-manager-contract/account-manager/members") {}

/** The accounts a member links to Google and Apple. */
export class AccountManagerLinks extends Manager.Contract<
  AccountManagerLinks,
  {
    begin(memberId: number, provider: Provider): Effect.Effect<LinkStart, LinkRejected>;
    unlink(memberId: number, accountId: number): Effect.Effect<void, AccountNotFound>;
  }
>()("@h4hkit/skippy-account-manager-contract/account-manager/links") {}
```

- The key ends with the module, then one noun for the family of use cases: `account-manager/members`. The class joins them: `AccountManagerMembers`.
- The data types and errors belong to the module: its services share them.
- The implementation package exports one layer per service (`AccountManagerMembersLive`, `AccountManagerLinksLive`), each in its own file. What they share, such as configuration or mapping a record to the contract's type, is a private module in the package (`src/shared.ts`), which the entry doesn't export.
- The services never call each other directly; one that needs another queues a [job](#jobs), as any manager does. An app provides each one it uses: `Layer.mergeAll(AccountManagerMembersLive, AccountManagerLinksLive)`.
- A job is handled by one service: the worker's `Job.worker(SyncCalendarsJob, …)` calls `CalendarManagerSync.sync`.

## The implementation

```ts
import { FormattingEngine } from "@h4hkit/skippy-formatting-engine-contract";
import { MessageAccess, type MessageRecord } from "@h4hkit/skippy-message-access-contract";
import { Manager } from "@h4hkit/service-ifx";
import {
  InvalidName,
  WelcomeManager,
  WelcomeUnavailable,
} from "@h4hkit/skippy-welcome-manager-contract";
import { Effect } from "effect";

// What failed below stays in `cause`; callers get a message that is safe to show.
const unavailable = (cause: unknown) =>
  new WelcomeUnavailable({ message: "Welcomes are unavailable right now.", cause });

/** Welcomes now, or later through `DeliveryJob`. */
export const WelcomeManagerLive = Manager.layer(
  WelcomeManager,
  Effect.gen(function* () {
    // Take every dependency here, once, when the layer is built: this is what the compiler checks.
    const formatting = yield* FormattingEngine;
    const messages = yield* MessageAccess;

    const greet = Effect.fn("WelcomeManager.greet")(function* (name: string) {
      return yield* formatting
        .format(name)
        .pipe(Effect.mapError((e) => new InvalidName({ name: e.name, reason: e.reason })));
    });

    return {
      greet,
      recent: Effect.fn("WelcomeManager.recent")(function* () {
        const recent = yield* messages.listRecent(10).pipe(Effect.mapError(unavailable));
        return recent.map(toWelcome); // map the access contract's data to this contract's
      }),
      // …
    };
  }),
);
```

- Use `<Kind>.layer(contract, buildEffect)`, or `<Kind>.succeed(contract, implementation)` when there are no dependencies. The compiler checks what the build effect asks for against [the layer table](../.agents/skills/system-design-rules/SKILL.md#the-layers).
- Wrap each operation in `Effect.fn("<Contract>.<operation>")`, which names its span in traces.
- Map each dependency's errors and data to your own contract's. Callers never see a lower layer's types.
- Name it [after the contract](../.agents/skills/system-design-rules/references/packages.md#implementation-names): `WelcomeManagerLive` when there is one implementation, otherwise by what makes it distinct (`MessageAccessPostgres`).

### A base class

When implementations share most of their code, put it in an abstract base class in the package of the backend they share, or a `<service>-base` package (see [base classes](../.agents/skills/system-design-rules/references/packages.md#base-classes)). Declare it with `<Kind>.Base(contract)`, and make it implement the contract's shape, so a subclass that leaves an operation out doesn't compile:

```ts
import { ResourceAccess } from "@h4hkit/service-ifx";
import { CalendarAccessProvider } from "@h4hkit/skippy-calendar-access-contract";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { type Context, Effect } from "effect";

export abstract class CalendarAccessProviderBase
  extends ResourceAccess.Base(CalendarAccessProvider)
  implements Context.Service.Shape<typeof CalendarAccessProvider>
{
  protected readonly store: CalendarStore;

  constructor(protected readonly db: EffectPgDatabase) {
    super();
    this.store = new CalendarStore(db); // what the module's services share
  }

  /** What each provider does differently. */
  protected abstract fetchChanges(
    request: PullRequest,
  ): Effect.Effect<Changes, CalendarAccessError>;

  pull(request: PullRequest) {
    return Effect.gen({ self: this }, function* () {
      const changes = yield* this.fetchChanges(request);
      // … store them with this.db
    });
  }
}
```

Each subclass, in its own package, takes its extra dependencies through its constructor, and is exported as a layer that builds it:

```ts
class GoogleCalendar extends CalendarAccessProviderBase {
  constructor(
    db: EffectPgDatabase,
    private readonly http: Context.Service.Shape<typeof HttpUtility>,
  ) {
    super(db);
  }
  protected fetchChanges(request: PullRequest) {
    /* … this.http … */
  }
}

export const CalendarAccessProviderGoogle = ResourceAccess.layer(
  CalendarAccessProvider,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    const http = yield* HttpUtility;
    return new GoogleCalendar(db, http);
  }),
);
```

- Dependencies reach the class only through its constructor, from the layer. The compiler checks the layer's build effect, so the layer rules hold: a contract method can't require a service, so a class can't take one any other way.
- `Base` binds every method to the instance, so `const { pull } = yield* CalendarAccessProvider` keeps working.
- `system-map` follows `this.x` to the subclass's member and `super.x` to the base's, a constructor parameter to the argument the layer passes, and a method of an object the class holds (`this.store.append(…)`) to that method, so each subclass's call chains include the base's code and the store's.

### Code a module's services share

A [ResourceAccess module](../.agents/skills/system-design-rules/SKILL.md#resourceaccess)'s services share code by composition: put it in a class of its own, private to the package, and give each service's implementation an instance. The calendar's `CalendarStore` holds the database and the events' versions; `CalendarAccessEventsPostgres`, `CalendarAccessSchedulePostgres` and the providers' base class each build one; the user module's services each build a `UserStore`. Don't make one class implement several contracts: each implementation serves one, so the map and the layer rules see each service on its own.

### Choosing an implementation per call: Strategy

An app usually picks one implementation of a contract. When the caller must pick one per call, such as the CalendarAccessProvider for an account's provider, the app provides a **strategy** instead: every implementation, built once, keyed by name.

```ts
// In the app: each implementation once.
const Providers = Strategy.layer(CalendarAccessProvider, {
  google: CalendarAccessProviderGoogle,
  apple: CalendarAccessProviderApple,
});
```

A service that needs one asks for `Strategy.of(contract)`, and provides the chosen implementation to the call:

```ts
const providers = yield * Strategy.of(CalendarAccessProvider);
yield *
  CalendarAccessProvider.use((access) => access.discover(request)).pipe(
    Effect.provide(providers.select(account.provider)),
  );
```

- Given `{ default: "google" }`, the strategy also provides the contract itself, as that implementation, for callers that don't care which. Prefer no default: what every implementation does the same way belongs in a service of its own, as the calendar's schedule and events are, so no caller gets a provider it didn't choose.

- The strategy is held to the layer rules of its contract's kind: a manager may depend on a strategy of ResourceAccess, an engine may not.
- `select` with a key the strategy doesn't have is a defect.
- It is built on Effect's `LayerMap`: each implementation is built once, on first use, and kept.

## Tests

Each implementation package tests its implementation against stubs of the contracts it calls. Build a stub with the same `<Kind>.succeed` or `<Kind>.layer`:

```ts
import { FormattingEngine, FormattingError } from "@h4hkit/skippy-formatting-engine-contract";
import { Engine } from "@h4hkit/service-ifx";
import { WelcomeManager } from "@h4hkit/skippy-welcome-manager-contract";
import { Effect, Layer } from "effect";
import { expect, test } from "vite-plus/test";
import { WelcomeManagerLive } from "./welcome-manager-live";

// A stand-in for the formatting-engine packages, which this package must not depend on.
const FormattingStub = Engine.succeed(FormattingEngine, {
  format: (name) =>
    name.trim() === ""
      ? Effect.fail(new FormattingError({ name, reason: "The name is blank." }))
      : Effect.succeed(`Hello, ${name}`),
});

const run = <A, E>(effect: Effect.Effect<A, E, WelcomeManager>) =>
  Effect.runPromise(
    effect.pipe(Effect.provide(WelcomeManagerLive.pipe(Layer.provide([FormattingStub /* … */])))),
  );

test("a blank name is rejected", async () => {
  const error = await run(WelcomeManager.use((m) => Effect.flip(m.greet(" "))));
  expect(error).toMatchObject({ _tag: "InvalidName", reason: "The name is blank." });
});
```

- `vp test run` in the package, or `just test` for all of them.
- Tests that need Postgres read `DB_URI` and skip without it: `test.skipIf(process.env["DB_URI"] === undefined)(…)`. Start `just dev` and export `DB_URI` to run them.
- A test that assembles several real managers, such as a job going from one to another, belongs in an app: only an app may depend on implementations.

## Wiring it into an app

Only apps choose implementations. Add the implementation packages, and the contracts the app's code names, to the app's `package.json`.

**Web.** Add the managers to `Managers` in `20_Apps/skippy-web/src/server/runtime.ts`, with the implementations of everything they need:

```ts
const Managers = WelcomeManagerLive.pipe(
  Layer.provide([
    FormattingEngineLive,
    PunctuationEngineLive,
    IdUtilityNanoid,
    MessageAccessPostgres,
  ]),
  Layer.provide(DatabaseUtilityPostgres),
);
```

`DatabaseUtilityPostgres` goes once, below everything that needs the database. Then call a manager from a server function, in `src/server/<feature>.ts`. A server function is a client: it validates input, makes one call to a manager and maps the result.

```ts
import { WelcomeManager } from "@h4hkit/skippy-welcome-manager-contract";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Schema } from "effect";
import { run } from "./runtime";

const NameInput = Schema.toStandardSchemaV1(
  Schema.Struct({ name: Schema.String.check(Schema.isMaxLength(200)) }),
);

/** An expected failure is returned, not thrown; anything else becomes `ServerFunctionFailed`. */
export const welcomeLater = createServerFn({ method: "POST" })
  .validator(NameInput)
  .handler(({ data }) =>
    run(
      WelcomeManager.use((m) => m.welcomeLater(data.name)).pipe(
        Effect.map((welcome) => ({ ok: true as const, welcome })),
        Effect.catchTag("InvalidName", (e) =>
          Effect.succeed({ ok: false as const, error: e.reason }),
        ),
      ),
    ),
  );
```

A route's `loader` calls a server function, so the page is rendered with its data on the server. `run` lets through only effects that call managers; reaching anything else is a compile error.

**Worker.** Managers that jobs or workflows target go in `Managers` in `20_Apps/skippy-worker/src/worker.ts`, and their job workers in `Workers` (see [jobs](#jobs)).

**CLI.** A command is a client too. Wrap its effect in `Client.call(...)` and provide what it needs with `Command.provide`, as `startup` does in `20_Apps/skippy-cli/src/cli.ts`.

## A ResourceAccess on Postgres

A ResourceAccess whose data lives in Postgres owns its tables, their migrations and its `migrate()`, all in one Postgres schema named after its prefix (`MessageAccess` → `message`). Follow the [table conventions](System_Design_Guidelines/data.md#table-conventions); the example below is cut down and doesn't.

```text
30_Packages/30-skippy-message-access-postgres/
├── drizzle.config.ts
├── drizzle/                         migrations, written by `just db-generate`, committed
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts
    ├── schema.ts                    the Drizzle tables
    ├── migrations.ts                bundles drizzle/ into the code
    ├── message-access-postgres.ts
    └── message-access-postgres.test.ts
```

Its `package.json` depends on `drizzle-orm` and `@h4hkit/skippy-database-utility-contract`, with `drizzle-kit` and `vite` as dev dependencies (plus `@h4hkit/skippy-database-utility-postgres` for its test), and adds the script `"db:generate": "drizzle-kit generate"`.

`drizzle.config.ts`:

```ts
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
  // Only this access's schema, with its migration journal in it.
  schemaFilter: ["message"],
  migrations: { schema: "message" },
});
```

`src/schema.ts`. Check [the driver's limits](persistence.md) before you pick column types:

```ts
import { pgSchema, text, timestamp } from "drizzle-orm/pg-core";

/** Every table MessageAccess owns is in this schema. */
export const message = pgSchema("message");

export const messages = message.table("messages", {
  id: text().primaryKey(),
  recipient: text().notNull(),
  text: text().notNull(),
  status: text({ enum: ["pending", "delivered"] }).notNull(),
  storedAt: timestamp("stored_at", { withTimezone: true }).notNull().defaultNow(),
});
```

`src/migrations.ts` bundles the committed migrations into the code, so the CLI that runs them needs no files on disk:

```ts
/// <reference types="vite/client" />
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";

/** The committed migrations in `../drizzle`, bundled at build time (`<folder>` → SQL). */
const files = import.meta.glob<string>("../drizzle/*/migration.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Writes the bundled migrations to a temporary folder for the length of `use`, then removes it. */
export const withMigrationsFolder = <A, E, R>(use: (folder: string) => Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.promise(async () => {
      const folder = await mkdtemp(join(tmpdir(), "message-access-migrations-"));
      for (const [path, sql] of Object.entries(files)) {
        const name = path.split("/").at(-2) ?? path;
        await mkdir(join(folder, name));
        await writeFile(join(folder, name, "migration.sql"), sql);
      }
      return folder;
    }),
    use,
    (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
  );
```

The implementation reaches the database only through `DatabaseUtility`:

```ts
import { DatabaseUtility } from "@h4hkit/skippy-database-utility-contract";
import { MessageAccess, MessageAccessError } from "@h4hkit/skippy-message-access-contract";
import { ResourceAccess } from "@h4hkit/service-ifx";
import { desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/effect-postgres/migrator";
import { Effect } from "effect";
import { withMigrationsFolder } from "./migrations";
import { messages } from "./schema";

// The driver's error stays in `cause`, for logs and traces; callers see only what failed.
const accessError = (operation: string) => (cause: unknown) =>
  new MessageAccessError({ message: `Messages could not be ${operation}.`, cause });

/** `MessageAccess` in Postgres, through `DatabaseUtility`. */
export const MessageAccessPostgres = ResourceAccess.layer(
  MessageAccess,
  Effect.gen(function* () {
    const { drizzle: db } = yield* DatabaseUtility;
    return {
      migrate: Effect.fn("MessageAccess.migrate")(function* () {
        // The journal goes in this access's schema, apart from every other access's.
        yield* withMigrationsFolder((migrationsFolder) =>
          migrate(db, { migrationsFolder, migrationsSchema: "message" }),
        ).pipe(Effect.mapError(accessError("migrated")));
      }),
      markDelivered: Effect.fn("MessageAccess.markDelivered")(function* (id: string) {
        yield* db
          .update(messages)
          .set({ status: "delivered" })
          .where(eq(messages.id, id))
          .pipe(Effect.mapError(accessError("updated")));
      }),
      // …
    } satisfies MessageAccess["Service"];
  }),
);
```

Then:

1. **Generate the migration:** `just db-generate 30-skippy-message-access-postgres create-messages`. Commit `drizzle/`. Never change `schema.ts` without generating one.
2. **Add the startup step.** In `30_Packages/10-skippy-startup-manager/src/startup-manager-live.ts`, take the contract and add a step, in the order it must run:

   ```ts
   const messages = yield * MessageAccess;
   // …
   yield * step("migrate messages", messages.migrate());
   ```

   Add the contract to the startup manager's `package.json`, and a stub of it to its test.

3. **Wire the step** in `20_Apps/skippy-cli/src/cli.ts`: add `MessageAccessPostgres` to the layers provided to `StartupManagerLive`, and the package to the CLI's `package.json`.

### A conformance suite

When a contract has more than one implementation (a Postgres one, and a memory one for tests), the contract package can export a suite each implementation runs, from `./testing`:

```json
"exports": { ".": "./src/index.ts", "./testing": "./src/testing.ts" }
```

```ts
// src/testing.ts in the contract package (add vite-plus to its devDependencies)
export const describeMessageAccess = (
  name: string,
  layer: Layer.Layer<MessageAccess, unknown>,
  options: { readonly skip?: boolean } = {},
) =>
  describe.skipIf(options.skip ?? false)(`MessageAccess (${name})`, () => {
    test("migrates, stores, lists newest first and marks delivered", async () => {
      // … call migrate() first, then exercise every operation
    });
  });

// in each implementation package
describeMessageAccess(
  "postgres",
  MessageAccessPostgres.pipe(Layer.provide(DatabaseUtilityPostgres)),
  {
    skip: process.env["DB_URI"] === undefined,
  },
);
```

A memory implementation's `migrate()` does nothing.

## Jobs

A manager reaches another manager, or another service of its own module, only by queueing a **job** ([why](../.agents/skills/system-design-rules/SKILL.md#managers)). Jobs and durable workflows both come from Effect 4 itself (`effect/persistence` and `effect/workflow`); never use the Effect 3 packages `@effect/workflow` or `@effect/cluster`. Often both work together: a job starts a workflow manager.

1. **Declare the job** in the _target_ manager's contract package, next to its contract, and export it from `index.ts`:

   ```ts
   export const DeliveryJob = Job.make("delivery", { payload: { messageId: Schema.String } });
   ```

2. **Queue it** from the calling manager, which depends on the job's client and on the target's contract package (for the job, never for its implementation):

   ```ts
   const deliveries = yield * DeliveryJob.Client;
   // …
   yield *
     deliveries
       .enqueue({ messageId: record.id }, { id: record.id })
       .pipe(Effect.mapError(unavailable));
   ```

   The `id` makes queueing the same job twice harmless.

3. **Give the caller's app the client.** Wherever the calling manager runs:

   ```ts
   Job.client(DeliveryJob).pipe(
     Layer.provide(Job.queueFrom(QueueUtility)),
     Layer.provide(QueueUtilityPostgres),
   );
   ```

   `QueueUtilityPostgres` needs the SQL client that `DatabaseUtilityPostgres` provides, so provide that below it.

4. **Run it in the worker.** In `20_Apps/skippy-worker/src/worker.ts`, add the target manager to `Managers` and a worker to `Workers`. The handler is a client: it calls one manager.

   ```ts
   export const Managers = DeliveryManagerWorkflow.pipe(Layer.provide(MessageAccessPostgres));
   export const Workers = Job.worker(DeliveryJob, ({ messageId }) =>
     DeliveryManager.use((m) => m.deliver(messageId)),
   );
   ```

   `main.ts` already provides the queue, the database and the workflow engine.

How jobs run:

- They run on `JobQueue`, a technology-neutral port in `40_Ifx/service-ifx`. Apps provide it from `QueueUtility` with `Job.queueFrom(QueueUtility)`; `QueueUtilityPostgres` stores the jobs in Postgres. `web` only enqueues them; `20_Apps/skippy-worker` runs them, so restarting `web` doesn't interrupt them.
- A job is delivered **at least once**, so its handler, and what the manager does with it, must be safe to repeat.
- A failed run is logged as a warning and retried with backoff (from 1 second, up to 5 minutes). After `maxAttempts` failed runs (10 unless `Job.make` says otherwise) the job is **dead-lettered**: logged as an error, counted in the `job_dead_lettered` metric, and never run again. Whatever it was meant to do must then be handled by hand.
- When the queue itself fails, such as when the database is unreachable, the worker logs it and backs off (200 ms, doubling, up to 30 seconds).

In tests, use `Job.queueMemory` in place of the queue:

```ts
const Caller = WelcomeManagerLive.pipe(
  Layer.provide([Job.client(DeliveryJob) /* stubs */]),
  Layer.provide(Job.queueMemory),
);
```

## Durable workflows

A manager whose sequence waits a long time, or must survive restarts, is a durable workflow, implemented with `Manager.workflow`; the workflow body is held to the manager rules.

```ts
const Delivery = Workflow.make("delivery", {
  payload: { messageId: Schema.String },
  idempotencyKey: ({ messageId }) => messageId,
  error: DeliveryUnavailable,
});

export const DeliveryManagerWorkflow = Manager.workflow(DeliveryManager, {
  workflow: Delivery,
  body: ({ messageId }) =>
    Effect.gen(function* () {
      yield* DurableClock.sleep({ name: "in-transit", duration: "5 seconds" });
      yield* Activity.make({
        name: "mark-delivered",
        error: DeliveryUnavailable,
        execute: MessageAccess.use((a) => a.markDelivered(messageId)).pipe(
          Effect.mapError((cause) => new DeliveryUnavailable({ message: cause.message, cause })),
        ),
      });
    }),
  make: (handle) => ({ deliver: (messageId) => handle.execute({ messageId }) }),
});
```

`make` may also be an effect, when operations beside the workflow need dependencies. `CalendarManagerSync.sync` claims the due accounts, then starts the workflow, which the contract doesn't show, for each:

```ts
make: (handle) =>
  Effect.gen(function* () {
    const schedule = yield* CalendarAccessSchedule;
    return {
      sync: () =>
        Effect.gen(function* () {
          const due = yield* schedule.claimDue(yield* DateTime.now, 100);
          yield* Effect.forEach(due, (each) => handle.start({ accountId: each.accountId, … }));
          // …
        }),
    };
  }),
```

Its dependencies are checked by the manager rules too. `system-map` draws the workflow's body under the operations that use `handle`.

Rules for workflow code:

- Put side effects in activities (`Activity.make`), and make them safe to retry.
- Use `DurableClock.sleep` to wait. A short sleep (60 seconds or less by default) is kept in memory; a longer one is persisted.
- `Workflow.make`'s `idempotencyKey` makes repeated starts of the same execution harmless.
- The workflow APIs are marked unstable. Check the docs bundled with the installed `effect` version: `node_modules/effect/src/workflow`.

Workflow managers run in the worker, on the cluster workflow engine (`effect/cluster` `ClusterWorkflowEngine`) with this process as the single runner and its state in Postgres. `skippy startup` creates the engine's tables; the worker builds its storage without migrations ([persistence.md](persistence.md#tables-and-migrations)). Test one alone, in its package, with stubs of what it calls, `WorkflowEngine.layerMemory`, and `TestClock` to step past durable sleeps:

```ts
Effect.provide(DeliveryManagerWorkflow.pipe(Layer.provide([MessageAccessStub, WorkflowEngine.layerMemory]))),
Effect.provide(TestClock.layer()),
```

Test a whole chain (one manager queues a job, the worker hands it to another manager) in `20_Apps/skippy-worker`, on `Job.queueMemory`: only an app may assemble two managers.

## Before you push

Run what [CLAUDE.md](../CLAUDE.md#git-workflow) asks (`just ci`, and `just uat` when an app or anything it depends on changed). Also:

- Add a Playwright test in `60_UAT/tests` for a new use case a user can see.
- `just map` shows the result as a diagram: a quick way to spot a call in the wrong direction.
- Update the docs when a rule, a command or the shape of the system changes.

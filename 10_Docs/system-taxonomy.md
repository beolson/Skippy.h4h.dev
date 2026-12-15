# System taxonomy

The system is decomposed by **volatility**: each layer, and each service in it, encapsulates one area of likely change, so that a change stays inside one service. This page says what belongs in each layer, which layer may call which, and how services and their packages are named.

`40_Ifx/service-ifx` (`@h4hkit/service-ifx`) enforces most of these rules in the TypeScript compiler, on top of Effect's `Context.Service` and `Layer`. [Building services](#building-services) shows the API; [building-services.md](building-services.md) walks through adding a service, step by step.

The examples on this page come from the **welcome sample**, a small system kept as a test fixture in [`40_Ifx/system-map/test/__fixtures__/sample`](../40_Ifx/system-map/test/__fixtures__/sample). Of the services named here, only `StartupManager`, `DatabaseUtility` and `QueueUtility` exist in `30_Packages`.

## The layers

```text
Clients          web, worker, CLI                      who uses the system
   │
Managers         WelcomeManager, DeliveryManager, …     the sequence of the use cases
   │    ╲
   │   Engines   FormattingEngine, PunctuationEngine    how a business activity is done
   │    ╱
ResourceAccess   MessageAccess                          how a resource is reached
   │
Resources        Postgres, external APIs                where the data lives

Utilities        IdUtility, QueueUtility, …             cross-cutting, used by any layer
```

Calls go **down** the layers, never up. Sideways calls are allowed only where the table below says so.

| Layer              | Encapsulates the volatility in…                                                      | May call                                                                     |
| ------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| **Client**         | Who uses the system and how: web pages, server functions, job workers, a CLI         | Managers only                                                                |
| **Manager**        | The sequence of a use case: the order and timing of its steps                        | Engines, ResourceAccess, utilities; another manager **only by a queued job** |
| **Engine**         | How a business activity is carried out: rules, calculations, algorithms              | Utilities                                                                    |
| **ResourceAccess** | How a resource is reached: where data is kept, which backend, the resource's own API | Utilities                                                                    |
| **Utility**        | A cross-cutting capability any layer may need: ids, queues, a 3rd-party library      | Services that aren't ours, never managers, engines or ResourceAccess         |

### Clients

Clients are the system's entry points: the web app's server functions, the worker's job handlers, the CLI's commands. They change when the people or systems using us change.

- A client contains **no business logic**. It validates input, makes one call to a manager, and maps the result.
- A client calls **only managers**. It never reaches an engine, a ResourceAccess or a utility directly.

### Managers

A manager encapsulates the **sequence** of a family of use cases: which steps happen, in what order and when. When the business changes _what we do_, the change belongs in a manager.

- A manager is a **module** of services, one for each family of use cases it runs: `AccountManager` is its `members`, `links` and `session` services. Each service has its own contract with one method per use case (`members.add`, `members.invite`, `members.remove`), so the system map shows every use case, and no method takes a command that hides several. A manager with one family of use cases is a module of one service, named after the module: `StartupManager`.
- The services of a module never call each other: like managers, they are separate entry points. What they share (configuration, mapping records to the contract's types) is private code in the module's implementation package.
- Managers orchestrate; they don't hold business rules (those go in engines) or know how data is stored (that goes in ResourceAccess).
- A manager may call engines, ResourceAccess and utilities.
- A manager **never calls another manager directly**. To hand work on, it queues a job that the other manager runs later. This is how long-running work, such as background jobs, leaves the request that started it.
- A manager whose sequence must survive restarts, or that waits a long time, is a **durable workflow**. Others are plain managers, including `StartupManager`, which runs before there is a database to hold workflow state.
- Examples: `StartupManager` (what must happen before the apps start), `AccountManager` (`members`, `links`, `session`); in the sample, `WelcomeManager` (`greetings`, now or later, and `history`) and `DeliveryManager` (delivering a message after a delay).

### Engines

An engine encapsulates **how** a business activity is done: a rule set, a calculation, an algorithm. When the business changes _how we do something_, the change belongs in an engine. An engine is often what a manager splits out once it grows too complex.

- Engines are reused by several managers or use cases.
- An engine may call utilities, and **never another engine**. When a use case needs two engines, the manager calls both: sequencing them is the manager's job.
- An engine **never touches a resource**: it gets the data it needs from its caller.
- Examples: `FormattingEngine` (turning a name into a greeting) and `PunctuationEngine` (how a sentence ends). `WelcomeManager` calls one, then the other.

### ResourceAccess

A ResourceAccess encapsulates **how a resource is reached**: which database or API, its schema and query language, and how they map to our data. When storage or an external system changes, the change stays here.

- A ResourceAccess exposes **atomic business verbs** over the resource (`store`, `markDelivered`, `listRecent`), not CRUD or technology terms. Its callers can't tell which backend is behind it.
- One contract can have several implementations, one per backend (`MessageAccessMemory`, `MessageAccessPostgres`).
- A ResourceAccess may call only utilities. It reaches its resource through a utility that wraps the driver (`DatabaseUtility`).
- A ResourceAccess whose resource has storage exposes `migrate()`, which `StartupManager` calls at startup.
- A ResourceAccess on Postgres owns **one schema**, named after its prefix (`calendar-access` → `calendar`, `user-access` → `user`), and every table it owns is in it. Implementations of the same contract share its schema; so do the services of one [module](#a-resourceaccess-module); no two modules share one. Its migration journal lives there too.
- A ResourceAccess with many verbs over one resource may be a **module** of services, each over one part of it; see [a ResourceAccess module](#a-resourceaccess-module).
- A ResourceAccess never calls another ResourceAccess, an engine or a manager.

### Resources

Resources are the things a ResourceAccess reaches: Postgres, an external API, a file store. They aren't code we write. Only ResourceAccess (through its utilities) talks to them.

### Utilities

A utility encapsulates a **cross-cutting capability** that has nothing to do with our business: ids, queues, logging, a 3rd-party library. A good test: could it be used, unchanged, in an unrelated system?

- Any layer may use utilities.
- Utilities are the only services that may depend on services that aren't ours, such as a driver or an SDK client. 3rd-party code therefore enters the system through a utility.
- A utility never calls a manager, an engine, a ResourceAccess or another utility.
- Examples: `QueueUtility` (durable queues for jobs), `DatabaseUtility` (the Postgres database, through Drizzle); in the sample, `IdUtility` (wraps `nanoid`).

### Development tools

Tools in `40_Ifx` that only read the code, such as `system-map` (see [system-map.md](system-map.md)), are not services and are exempt from this taxonomy. They must not be imported by services or apps.

### The internal framework

`40_Ifx/service-ifx` is not a layer. It defines the layers, enforces the rules and provides technology-neutral plumbing (runtime, logging, telemetry, jobs). It contains **no technology** and depends on nothing in `30_Packages`: anything tied to a technology is a utility in `30_Packages` (`QueueUtilityPostgres`, `DatabaseUtilityPostgres`, which also opens the Postgres connection) or app wiring (the workflow engine).

Jobs run on `JobQueue`, a port `service-ifx` defines but doesn't implement. It is plumbing, not a service: an app plugs a queue utility into it with `Job.queueFrom(QueueUtility)`, and tests use `Job.queueMemory`.

## Contracts and packages

Each service is defined by a **contract**, which lives in its own package, separate from its implementations. A manager module's services are the exception: their contracts live together in the module's contract package, and their implementations in its implementation package, one layer each (`AccountManagerMembersLive`, `AccountManagerLinksLive`, `AccountManagerSessionLive`). A [ResourceAccess module](#a-resourceaccess-module)'s contracts live together the same way. `system-map check` holds a contract package to one service, or to one module's services.

- An implementation package depends on its own contract and on the contracts of the services it calls, **never on another implementation package**. Only apps choose implementations and assemble them. The one exception is a [base package](#base-classes) of the same contract.
- Each contract owns its data types and errors. `WelcomeManager` returns `Welcome`; `MessageAccess` returns `MessageRecord`. The manager maps between them, so clients never see a resource's model.
- A contract with more than one implementation has one package per implementation, named `<service>-<backend>`, so an app depends only on the backend it uses.

```text
30_Packages/
├── 10-skippy-startup-manager-contract/    10-skippy-startup-manager/
├── 40-skippy-database-utility-contract/   40-skippy-database-utility-postgres/
└── 40-skippy-queue-utility-contract/      40-skippy-queue-utility-postgres/
```

| Contract                    | Implementations                                                        |
| --------------------------- | ---------------------------------------------------------------------- |
| `startup-manager-contract`  | `startup-manager`                                                      |
| `database-utility-contract` | `database-utility-postgres`                                            |
| `queue-utility-contract`    | `queue-utility-postgres` (tests run jobs on `Job.queueMemory` instead) |

### A ResourceAccess module

A ResourceAccess with many verbs over one resource may be split, like a manager, into a **module** of services, each over one part of the resource. The calendar is one: `calendar-access` has three services, whose contracts live together in `30-skippy-calendar-access-contract`.

| Service                    | Contract                 | What it covers                                                      | Implementations                                                                                                         |
| -------------------------- | ------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `calendar-access/provider` | `CalendarAccessProvider` | the provider's side: listing calendars, landing changes, digesting  | one per provider, chosen per account by a [strategy](building-services.md#choosing-an-implementation-per-call-strategy) |
| `calendar-access/schedule` | `CalendarAccessSchedule` | which calendars sync, when, how it went; removing an account's data | `CalendarAccessSchedulePostgres`                                                                                        |
| `calendar-access/events`   | `CalendarAccessEvents`   | the shared calendar's events and members' changes to them           | `CalendarAccessEventsPostgres`                                                                                          |

- The split follows what varies: only the provider's side differs by provider, so only it is a strategy. A caller asks for the service it needs, and no caller has to choose a provider to read the schedule.
- The services share one schema and its migrations; one of them migrates it (`schedule.migrate()`).
- They share code by **composition**, not by being one class: each holds the module's store (`CalendarStore`, private to the package), which reads and writes the events' versions. An implementation is one class serving one contract.
- Name a module's services as a manager module's: one word after the module, `calendar-access/events` (class `CalendarAccessEvents`).

`user-access` is the other, split for a different reason: to put a boundary around the credentials.

| Service                   | Contract                | What it covers                                                                      |
| ------------------------- | ----------------------- | ----------------------------------------------------------------------------------- |
| `user-access/members`     | `UserAccessMembers`     | the household's members, and their guests in Entra; migrates `user.*`               |
| `user-access/accounts`    | `UserAccessAccounts`    | the connected accounts and their status, never their credentials                    |
| `user-access/credentials` | `UserAccessCredentials` | connecting (Google OAuth, iCloud), and encrypting, opening and revoking credentials |

Only the services that call `credentials` can reach a secret, and the map shows which they are: AccountManager's `links`, CalendarManager's `calendars` and IntegrationManager's `sync`. Only its layer reads `CREDENTIALS_KEY`, so an app that doesn't build it, such as `skippy startup`, never gets the key.

### Base classes

When several implementations of one contract share most of their code, such as a `CalendarAccessProvider` that lands and digests changes in Postgres the same way whether they come from Google or Apple, the shared code goes in a **base class** and each implementation is a subclass that fills in what differs.

```text
30_Packages/
├── 30-skippy-calendar-access-contract/   the module's contracts
├── 30-skippy-calendar-access-postgres/   abstract class CalendarAccessProviderBase: landing, digest rules, …
│                                         and the schedule's and events' implementations
├── 30-skippy-calendar-access-google/     class GoogleCalendar extends CalendarAccessProviderBase → CalendarAccessProviderGoogle
└── 30-skippy-calendar-access-apple/      class AppleCalendar extends CalendarAccessProviderBase → CalendarAccessProviderApple
```

- The base class lives in a package of the backend it shares, named `<service>-<backend>` (`calendar-access-postgres`), or `<service>-base` when the package holds nothing else. It depends on the contract and declares the class with `<Kind>.Base(contract)`; it may also export implementations of its own.
- A subclass package depends on its contract and its base package. It exports its implementation as a layer, as any implementation package does; the subclass itself stays inside the package.
- Each subclass is a separate implementation of the contract. A subclass may not be given a dependency its own kind may not call: the layer that constructs it is checked as any other.

See [a base class](building-services.md#a-base-class) for the code. When a caller picks among the implementations per call, by an account's provider for example, the app provides them together as a [strategy](building-services.md#choosing-an-implementation-per-call-strategy).

## Naming

These rules come from a C# method, where names are written in Pascal case. In JavaScript we write a name in kebab case wherever it is a string or a file system name, and in Pascal case only where TypeScript expects it: class and type identifiers.

| Where                                   | Case                         | Example                                                     |
| --------------------------------------- | ---------------------------- | ----------------------------------------------------------- |
| Contract class (TypeScript identifier)  | Pascal case                  | `WelcomeManager`                                            |
| Service key (the contract's runtime id) | kebab case                   | `"@h4hkit/skippy-welcome-manager-contract/welcome-manager"` |
| Package                                 | kebab case                   | `@h4hkit/skippy-welcome-manager-contract`                   |
| Folder                                  | kebab case, numbered by type | `30_Packages/10-skippy-welcome-manager-contract`            |
| File                                    | kebab case                   | `welcome-manager.ts`                                        |

### Service names

1. **A service name has two parts.** One word for the prefix, then the service's type as the suffix: `welcome-manager` (class `WelcomeManager`). `background-welcome-manager` breaks the rule. A module's service adds one more word, a noun for its family of use cases or its part of the resource, after the module: `account-manager/members` (class `AccountManagerMembers`), `calendar-access/events` (class `CalendarAccessEvents`). Only managers and ResourceAccess form modules.
2. **The suffix is always the type:** `manager`, `engine`, `access` (for ResourceAccess) or `utility`.
3. **The prefix depends on the type:**
   - **Managers:** a noun for the volatility the manager encapsulates in its use cases: `welcome-manager`, `delivery-manager`, `startup-manager`. A module's service: a noun for the family of use cases, `account-manager/members`, `integration-manager/cleanup`.
   - **Engines:** a noun for the activity the engine encapsulates: `formatting-engine`, `punctuation-engine`.
   - **ResourceAccess:** a noun for the resource, or for the data it provides to the use cases: `message-access`.
   - **Utilities:** a noun for what it provides: `id-utility`, `queue-utility`.
4. **Gerunds only for engines.** A gerund is a noun made by adding "-ing" to a verb. `formatting-engine` is fine; `greeting-manager` and `billing-access` are not. A gerund elsewhere in the business or access layers usually signals functional decomposition.
5. **No atomic business verbs in prefixes.** Verbs such as _store_, _mark delivered_ or _list_ belong in the operation names of ResourceAccess contracts (`MessageAccess.store`, `MessageAccess.markDelivered`), never in a service name.

### Folders

Folders in `30_Packages` start with a number for the service's type, so they sort by layer. The folder is the package name without its `@h4hkit/` scope, plus the number; only the folder is numbered.

| Prefix | Type           | Example folder                       | Package                                   |
| ------ | -------------- | ------------------------------------ | ----------------------------------------- |
| `10-`  | Manager        | `10-skippy-welcome-manager-contract` | `@h4hkit/skippy-welcome-manager-contract` |
| `20-`  | Engine         | `20-skippy-formatting-engine`        | `@h4hkit/skippy-formatting-engine`        |
| `30-`  | ResourceAccess | `30-skippy-message-access-postgres`  | `@h4hkit/skippy-message-access-postgres`  |
| `40-`  | Utility        | `40-skippy-id-utility`               | `@h4hkit/skippy-id-utility`               |

### Implementations

The exported implementation is named after the contract plus what makes it distinct: `MessageAccessPostgres`, `DeliveryManagerWorkflow`, `IdUtilityNanoid`. Use `Live` when there is a single implementation: `WelcomeManagerGreetingsLive`.

## Building services

### Declaring a contract

```ts
import { ResourceAccess } from "@h4hkit/service-ifx";

export class MessageAccess extends ResourceAccess.Contract<
  MessageAccess,
  {
    store(message: MessageRecord): Effect.Effect<void, MessageAccessError>;
    listRecent(limit: number): Effect.Effect<ReadonlyArray<MessageRecord>, MessageAccessError>;
  }
>()("@h4hkit/skippy-message-access-contract/message-access") {}
```

`Manager.Contract`, `Engine.Contract` and `Utility.Contract` work the same way. A contract is an ordinary Effect service: you can `yield*` it and call `.use`. It also carries its layer, and the last segment of its key must follow the [naming rules](#service-names); for a module's service, the last two: `…/account-manager/members`.

Contract methods must return `Effect<A, E, never>`. A method can't require a service, so dependencies are taken when the implementation is built, where they are checked.

### Implementing a contract

```ts
export const MessageAccessPostgres = ResourceAccess.layer(
  MessageAccess,
  Effect.gen(function* () {
    const { drizzle } = yield* DatabaseUtility; // a utility: allowed
    return { migrate: …, store: …, markDelivered: …, listRecent: … };
  }),
);
```

`Manager.layer`, `Engine.layer`, `ResourceAccess.layer` and `Utility.layer` each check what the build effect requires against [the layer table](#the-layers). Use `.succeed(contract, implementation)` when there are no dependencies.

A ResourceAccess contract can ship a conformance suite that every implementation runs: see [a conformance suite](building-services.md#a-conformance-suite).

### Manager to manager: queued jobs

To hand work to another manager, a manager queues a **job**, declared in the target manager's contract package:

```ts
export const DeliveryJob = Job.make("delivery", {
  payload: { messageId: Schema.String },
});
```

- The calling manager depends on `DeliveryJob.Client` and calls `enqueue(payload)`.
- A worker app runs the job with `Job.worker(DeliveryJob, (payload) => …)`. The handler is a **client**, so it may call only managers.
- Jobs run on the `JobQueue` port. Apps provide it from `QueueUtility`: `Job.queueFrom(QueueUtility)`, with `QueueUtilityPostgres` (`30_Packages/40-skippy-queue-utility-postgres`) below it. Tests use `Job.queueMemory`. Delivery is at least once, so handlers must be safe to repeat.
- A failed run is logged as a warning and retried with backoff (from 1 second, up to 5 minutes). After `maxAttempts` failed runs (10 unless `Job.make` says otherwise) the job is **dead-lettered**: it is logged as an error, counted in the `job_dead_lettered` metric, and never run again. Whatever it was meant to do must then be handled by hand.
- When the queue itself fails, such as when the database is unreachable, the worker logs it and backs off (200 ms, doubling, up to 30 seconds) rather than retrying at once.

### Managers as durable workflows

`Manager.workflow` implements a manager contract with an `effect/workflow` workflow. The workflow body is held to the manager rules.

```ts
export const DeliveryManagerWorkflow = Manager.workflow(DeliveryManager, {
  workflow: Delivery, // Workflow.make(…)
  body: ({ messageId }) =>
    Effect.gen(function* () {
      yield* DurableClock.sleep({ name: "in-transit", duration: "5 seconds" });
      yield* Activity.make({ name: "mark-delivered", execute: … });
    }),
  make: (handle) => ({ deliver: (id) => handle.execute({ messageId: id }) }),
});
```

The app chooses the engine by providing `WorkflowEngine`: the worker uses the cluster engine on Postgres; tests use `WorkflowEngine.layerMemory`. Use `Manager.layer` for managers that aren't workflows. See [workflows.md](workflows.md).

### Clients

Apps build their runtime with `Client.runtime(layer)` in place of `ManagedRuntime.make`. Its `run` accepts only effects that require managers:

```ts
client.run(WelcomeManagerGreetings.use((m) => m.welcome("world"))); // ok
client.run(MessageAccess.use((a) => a.listRecent(10))); // compile error: Client may not depend on ResourceAccess
```

Where an entry point runs effects some other way, such as an `effect/cli` command handler, wrap the effect in `Client.call(...)`. It applies the same check and returns the effect unchanged.

### System startup

Before the apps start, `20_Apps/skippy-cli` runs `skippy startup`. The command is a client of `StartupManager`, which runs the startup steps in order. Those are migrations: `migrate()` on each ResourceAccess with storage, then on `QueueUtility` (today, the only step). Every schema change happens there, never in the apps. See [persistence.md](persistence.md).

### The sample, end to end

How the welcome sample's pieces fit together, as an example of a whole use case:

1. `web`'s home page calls `WelcomeManagerGreetings.greet("world")`, which builds the text with `FormattingEngine`, then ends it with `PunctuationEngine`, and stores nothing. `WelcomeManagerGreetings.welcome` does the same, then gets an id from `IdUtility` (which wraps `nanoid`) and stores the message through `MessageAccess`.
2. **Welcome slowly** calls `WelcomeManagerGreetings.welcomeLater`. That stores a pending message and queues `DeliveryJob`.
3. `worker` takes the job and calls `DeliveryManager.deliver`. That is a durable workflow: it waits 5 seconds, then marks the message delivered.
4. The page polls `WelcomeManagerHistory.recent()`, the module's other service, until the welcome shows as delivered.

## What a service package exports

A service package exports its service and nothing else. From its entry (`"."`, the only path in `exports`):

- a **contract package** exports the contract class, and the data and errors in its signatures: interfaces, type aliases, `Schema` classes and values (including `Schema.TaggedError`s) and `Job.make` jobs. It may add `"./testing"` for a conformance suite every implementation runs;
- an **implementation package** exports its implementations (`WelcomeManagerGreetingsLive`, `MessageAccessPostgres`) and the types they need;
- a **base package** exports its [base class](#base-classes) (`CalendarAccessProviderBase`), and any implementations it has (`CalendarAccessSchedulePostgres`).

No helper functions, constants or tables. Logic another package needs is a service of its own (an engine for a business rule, a utility for a technical one), so it shows up in the call chains and obeys the layer rules. Something only tests need stays inside the package. A file a tool reads by path, such as the Drizzle schema `drizzle-kit` loads, may export what the tool needs, as long as the package entry doesn't re-export it.

## What the compiler checks, and what review checks

The compiler (through `40_Ifx/service-ifx`) rejects:

- a layer calling a layer it may not call. For example, a ResourceAccess that asks for an engine fails with:
  ```text
  "layer rule broken": "ResourceAccess may not depend on Engine @h4hkit/skippy-formatting-engine-contract/formatting-engine"
  ```
- a contract method that requires a service, which would hide a dependency from those checks;
- a service name that breaks naming rules 1, 2 or 4, with errors such as `"\"greeting-manager\": only engines may use a gerund as the prefix"`, or a module's service named by more than one word (`account-manager/linked-accounts`). The gerund check flags any prefix, or module service, ending in "-ing".

`system-map check` (part of `just check`) rejects what needs the whole workspace to see: **a service package that exports anything but its service** (see [what a service package exports](#what-a-service-package-exports)), **a contract package that declares more than one service**, unless they are one module's services, and **a table outside its ResourceAccess's schema**: one in `public`, one in another schema, or one in a package that implements no ResourceAccess. A [reference table](persistence.md#tables-and-migrations), declared only so a foreign key can name another access's table, is not the package's own and isn't reported.

Code review covers what neither can judge:

- whether code is in the right layer for the volatility it encapsulates;
- naming rules 3 and 5, and whether a class name matches its key;
- package boundaries: an implementation never importing another implementation, except its contract's base package.

`40_Ifx/service-ifx/src/rules.test.ts` holds one `@ts-expect-error` for every forbidden call and badly formed name. If a rule ever stops rejecting one, `just check` fails.

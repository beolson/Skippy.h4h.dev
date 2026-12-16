---
name: system-design-rules
description: The rules for structuring a system built on service-ifx - clients, managers, engines, ResourceAccess and utilities, what belongs in each, who may call whom, modules, jobs, contracts, packages and naming - plus the application's own guidelines. Use this whenever you decide where code or a responsibility belongs, add, split, rename, merge or review a service, contract, job or table, judge a proposed design, or the user asks about layers, the taxonomy, naming or who may call what, even for a change that looks small. For running a whole feature's design with the user, use design-feature-system, which applies these rules.
---

# System design rules

The system is decomposed by **volatility**: each service encapsulates one area of likely change, so that a change stays inside one service. When a rule below doesn't settle a question, ask what is likely to change, and put the things that change together behind one contract. Splitting by function ("a service that sends reminders") instead spreads each change over many services.

## Two sets of rules

1. **The core rules**, here: they hold for any system built on `40_Ifx/service-ifx`. The TypeScript compiler and `system-map check` enforce many of them.
2. **The application's guidelines**, in `10_Docs/System_Design_Guidelines/`: its standing decisions, data conventions and existing structure. Read **every** file in that folder before judging or proposing a structure. They change as decisions are made, so read them each time instead of relying on what you remember.

The guidelines add to the core rules, or narrow them. If a guideline contradicts a core rule, tell the user and ask which holds: where the compiler enforces the core rule, following the guideline wouldn't compile. If the folder is missing or empty, say so and continue with the core rules.

## The layers

```text
Clients          web, worker, CLI        who uses the system
   │
Managers                                 the sequence of the use cases
   │    ╲
   │   Engines                           how a business activity is done
   │
ResourceAccess                           how a resource is reached
   │
Resources        databases, APIs         where the data lives

Utilities                                cross-cutting, used by managers, engines and ResourceAccess
```

Calls go **down**, never up, and sideways only through a queued job.

| Layer              | Encapsulates the volatility in…                                           | May call                                                                      |
| ------------------ | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Client**         | Who uses the system and how: pages, server functions, job workers, a CLI  | Managers only                                                                 |
| **Manager**        | The sequence of a use case: the order and timing of its steps             | Engines, ResourceAccess, utilities; another manager service only by a **job** |
| **Engine**         | How a business activity is carried out: rules, calculations, algorithms   | Utilities                                                                     |
| **ResourceAccess** | How a resource is reached: the store or API, its schema, its protocol     | Utilities, and its own resource                                               |
| **Utility**        | A cross-cutting capability: ids, queues, a third-party library            | Only things that aren't our services, such as a driver or an SDK              |

## Where does it belong?

Take the responsibility and ask, in order:

1. Does it decide **which steps happen, and in what order**? A manager.
2. Does it know **how data is stored, or how an outside system is spoken to**? The ResourceAccess for that resource. This includes rules that must hold whenever the data is written, such as keeping its history.
3. Is it a **business rule or calculation that several managers or use cases need**, and that changes on its own? An engine. With only one caller, keep it as private code in that caller until a second one appears.
4. Could it be used **unchanged in an unrelated system**? A utility, once a second service needs it. Until then, it is private code in the one service that uses it.
5. Does it only **validate input and map a result** for one kind of user? The client.

Before adding a service, check that an existing one doesn't already encapsulate the same volatility. A new verb on an existing contract is usually better than a new service.

## Clients

A client has no business logic: it validates input, makes one call to a manager, and maps the result. If a page needs several calls to carry out one action, the sequence belongs in a manager.

## Managers

- A manager is a **module** of services, one for each family of use cases: `account-manager/members`, `account-manager/session`. A manager with one family is a single service named after the module: `startup-manager`.
- **Managers split by area of the business. Services within a manager split by who drives them.** Background syncing of a calendar is the calendar's work, so it is `calendar-manager/sync`, not a manager of its own. It is its own service because the worker runs it, and the web app shouldn't have to provide what it needs.
- **One method per use case**, with its own arguments, result and errors. A method that takes a command union hides use cases from the contract and from the system map.
- Managers orchestrate. Rules go in engines, and storage in ResourceAccess.
- A manager service **never calls another directly**, not even in the same module: each is a separate entry point. To hand work on, it queues a job, declared in the target manager's contract package. This is how long-running work leaves the request that started it.
- Jobs are delivered **at least once**, so what a job does must be safe to repeat.
- A manager whose sequence must survive restarts, or waits a long time, is a **durable workflow**. Others are plain managers.
- Code that a module's services share is private to the implementation package.

## Engines

- An engine **never calls another engine**. When a use case needs two, the manager calls both, because sequencing is the manager's job.
- An engine **never touches a resource**. Its caller passes in the data it needs.

## ResourceAccess

- It exposes **atomic business verbs** (`store`, `markDelivered`, `listRecent`), not CRUD or technology terms. A caller can't tell which backend is behind it.
- It never calls another ResourceAccess, an engine or a manager. When a use case needs two resources, the manager calls both and maps between them.
- One with storage in Postgres owns **one schema**, named after its prefix (`calendar-access` → `calendar`), and exposes `migrate()`. No other ResourceAccess reads or writes those tables.
- Backends are implementations of one contract. When callers choose one per call, such as by an account's provider, the app provides them as a **strategy**. Put the variation here, not in the manager.
- One with many verbs over one resource may be a **module** of services, each over one part of it. Split where something differs: only one part varies by backend, or only some callers may reach a part, such as credentials. The services share one schema, one of them migrates it, and they share code by composition.

## Utilities

A utility is where third-party code enters the system. It never calls a manager, an engine, a ResourceAccess or another utility.

## Contracts

- Every service is defined by a contract, in a package separate from its implementations. Only apps choose implementations.
- A contract owns its data types and errors. The caller maps between layers, so a client never sees a resource's model.
- Operations return `Effect.Effect<A, E>` and require nothing.
- Split errors by what the caller does about them: an expected failure it handles, and an unavailable one that wraps whatever failed below.

Packages, base classes, what a package may export, and what the compiler checks are in [references/packages.md](references/packages.md). Read it when you name packages, propose several implementations, or write the code.

## Naming

1. **A service name has two parts:** one word, then the type: `welcome-manager` (class `WelcomeManager`). `background-welcome-manager` breaks the rule. A service of a module adds one noun after the module: `account-manager/members` (class `AccountManagerMembers`). Only managers and ResourceAccess form modules.
2. **The suffix is the type:** `manager`, `engine`, `access` or `utility`.
3. **The prefix is a noun:** for a manager, the volatility its use cases share; for an engine, the activity; for a ResourceAccess, the resource or its data; for a utility, what it provides.
4. **Only engines may use a gerund** (`formatting-engine`). `billing-access` usually signals a split by function.
5. **No atomic verbs in a prefix.** _Store_ and _mark delivered_ are operations of a ResourceAccess, not names of services.

Names are kebab case wherever they are strings or file names: keys, packages, folders and files. Only TypeScript classes and types are Pascal case.

## Checking a design

For a `*.design.json`, run this first, with a map written by `just map-json`:

```bash
node .agents/skills/system-design-rules/scripts/check-layers.mjs <file>.design.json <map.json>
```

It reports forbidden calls, badly formed names, and tables in the wrong schema, for what the design states. It can't judge the rest, so go through these yourself:

- What volatility does each new service encapsulate? If you can't say in one sentence, it probably isn't a service.
- What would break if two new services were merged? If nothing would, merge them.
- Does every use case have its own method, and does each method have one clear caller?
- Does a manager contain a rule, or a ResourceAccess a sequence?
- Is anything there for a need that nobody stated?
- Does it meet every point of the application's guidelines?

When reviewing, name the rule and the consequence ("the engine reads the table, so changing the storage changes the rule"), then propose where it should go.

## Changing the rules

When the user states a rule that should hold for later designs too, offer to record it. Something about this application goes in the matching file in `10_Docs/System_Design_Guidelines/`. Something true of any system on `service-ifx` goes here, and may need a change to the compiler's or `system-map`'s checks. Write each rule in one place only.

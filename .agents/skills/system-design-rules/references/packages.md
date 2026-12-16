# Contracts, packages and checks

How the rules in [SKILL.md](../SKILL.md) show up in packages. The examples come from the [welcome sample](#the-welcome-sample).

## Contents

- [Contract and implementation packages](#contract-and-implementation-packages)
- [Folders](#folders)
- [What a service package exports](#what-a-service-package-exports)
- [Implementation names](#implementation-names)
- [Base classes](#base-classes)
- [The framework's API](#the-frameworks-api)
- [What is checked, and by what](#what-is-checked-and-by-what)
- [Outside the taxonomy](#outside-the-taxonomy)
- [The welcome sample](#the-welcome-sample)

## Contract and implementation packages

Each service's contract lives in its own package, separate from its implementations. A module's services are the exception: their contracts share one contract package. A manager module's implementations share one implementation package, with one layer each.

- An implementation package depends on its own contract and on the contracts of the services it calls, **never on another implementation package**. The one exception is a [base package](#base-classes) of the same contract.
- A contract with more than one implementation has one package per implementation, named `<service>-<backend>`, so an app depends only on the backend it uses.

## Folders

A folder in `30_Packages` is the package name without its scope, with a number for the type in front, so folders sort by layer. Only the folder is numbered.

| Prefix | Type           | Folder, in an application whose packages start with `acme-` |
| ------ | -------------- | ----------------------------------------------------------- |
| `10-`  | Manager        | `10-acme-welcome-manager-contract`                          |
| `20-`  | Engine         | `20-acme-formatting-engine`                                 |
| `30-`  | ResourceAccess | `30-acme-message-access-postgres`                           |
| `40-`  | Utility        | `40-acme-id-utility`                                        |

A contract's key is `<package>/<service name>`: `…/acme-welcome-manager-contract/welcome-manager`, or `…/acme-account-manager-contract/account-manager/members` for a module's service.

Packages in `40_Ifx` are reusable outside the application, so they never depend on its packages.

## What a service package exports

A service package exports its service and nothing else, from its entry (`"."`):

- a **contract package**: the contract class, and the data and errors in its signatures: interfaces, type aliases, `Schema` classes and values (including `Schema.TaggedError`s) and `Job.make` jobs. It may add `"./testing"` for a conformance suite that every implementation runs;
- an **implementation package**: its implementations and the types they need;
- a **base package**: its base class, and any implementations it has.

It exports no helper functions, constants or tables. Logic that another package needs is a service of its own (an engine for a business rule, a utility for a technical one), so it shows up in the call chains and obeys the layer rules. A file a tool reads by path, such as a Drizzle schema, may export what the tool needs, as long as the entry doesn't re-export it.

## Implementation names

The contract's name plus what makes the implementation distinct: `MessageAccessPostgres`, `DeliveryManagerWorkflow`, `IdUtilityNanoid`. Use `Live` when there is only one: `WelcomeManagerGreetingsLive`.

## Base classes

When several implementations of one contract share most of their code, the shared code goes in a **base class**, and each implementation is a subclass that fills in what differs.

- The base class lives in a package of the backend it shares, named `<service>-<backend>`, or `<service>-base` when the package holds nothing else. It is declared with `<Kind>.Base(contract)`. The package may also export implementations of its own.
- A subclass package depends on its contract and its base package. It exports its implementation as a layer, and the subclass stays inside the package.
- A subclass may not be given a dependency its own kind may not call: the layer that constructs it is checked as any other.

A module's services share code differently, by **composition**: each holds an instance of a class private to the package. One class never serves several contracts, so the map and the layer rules see each service on its own.

## The framework's API

| Need                                         | Use                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| Declare a contract                           | `Manager.Contract`, `Engine.Contract`, `ResourceAccess.Contract`, `Utility.Contract` |
| Implement it                                 | `<Kind>.layer(contract, build)`, or `.succeed` when it has no dependencies     |
| Implement a manager as a durable workflow    | `Manager.workflow`                                                             |
| Hand work to another manager service         | `Job.make` in the target's contract package; run by `Job.worker` in an app     |
| Build an app's runtime, limited to managers  | `Client.runtime`; `Client.call` where effects run some other way               |

Take dependencies when the layer is built, not per call: that is where they are checked. `service-ifx` itself contains no technology. Anything tied to one is a utility, or app wiring.

## What is checked, and by what

**The compiler**, through `service-ifx`:

- a layer calling a layer it may not call: `"ResourceAccess may not depend on Engine …"`;
- a contract method that requires a service, which would hide a dependency;
- a name that breaks naming rules 1, 2 or 4.

**`system-map check`**, part of `just check`, for what needs the whole workspace:

- a service package that exports anything but its service;
- a contract package that declares more than one service, unless they are one module's;
- a table outside its ResourceAccess's schema;
- table conventions: keys, audit columns and foreign keys.

**Review**, for what neither can judge:

- whether code is in the right layer for the volatility it encapsulates;
- naming rules 3 and 5, and whether a class name matches its key;
- an implementation importing another implementation.

A design has no code yet, so the first two see none of it. `scripts/check-layers.mjs` covers the calls, names and schemas of a design.

## Outside the taxonomy

`40_Ifx/service-ifx` is not a layer: it defines the layers. Development tools in `40_Ifx` that only read the code, such as `system-map`, are not services either, and services and apps must not import them.

## The welcome sample

A small, complete system, analyzed but never run, is in `40_Ifx/system-map/test/__fixtures__/sample`. Read it for whole files. One use case:

1. The web app's home page calls `WelcomeManagerGreetings.welcomeLater`, which stores a pending message through `MessageAccess` and queues `DeliveryJob`.
2. The worker takes the job and calls `DeliveryManager.deliver`, a durable workflow that waits 5 seconds, then marks the message delivered.
3. The page polls `WelcomeManagerHistory.recent()`, the module's other service, until the message shows as delivered.

`greet` shows two engines in one use case: the manager calls `FormattingEngine`, then `PunctuationEngine`.

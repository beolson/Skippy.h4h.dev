# Overview

Skippy is a web app built from a small stack: TanStack Start for the web, Effect for logic, Postgres for data, Vite+ as the toolchain and Aspire to run everything locally.

## Layers

| Folder              | Contains                                                 | May import                    |
| ------------------- | -------------------------------------------------------- | ----------------------------- |
| `20_Apps`           | Runnable things: apps, background workers, scripts       | `30_Packages`, `40_Ifx`       |
| `30_Packages`       | Business logic, written as Effect services               | other `30_Packages`, `40_Ifx` |
| `40_Ifx`            | Internal framework that knows nothing about the business | other `40_Ifx`                |
| `50_Infrastructure` | The Aspire apphost, and config for what it runs (Garage) | nothing in the workspace      |
| `60_UAT`            | Playwright tests that exercise the running app           | nothing in the workspace      |

Nothing imports an app, and packages never form a cycle.

## Business logic

Business logic is built from managers, engines, ResourceAccess and utilities, each with its own contract package. `40_Ifx/service-ifx` enforces which may call which, and how they are named. Read the [system design rules](../.agents/skills/system-design-rules/SKILL.md) first, then [building-services.md](building-services.md) to add a service. To see them as diagrams, run `just map` ([system-map.md](system-map.md)).

The services today, and the features they serve, are listed in [building-services.md](building-services.md#the-packages-today); each feature's requirements, designs and README are in its folder in [features/](features/).

## The apps

| App                     | Aspire resource | Does                                                                    |
| ----------------------- | --------------- | ----------------------------------------------------------------------- |
| `20_Apps/skippy-cli`    | `startup`       | `skippy startup`: runs `StartupManager` (migrations), then exits        |
| `20_Apps/skippy-worker` | `worker`        | Runs queued jobs and durable workflows                                  |
| `20_Apps/skippy-web`    | `web`           | The TanStack Start site: pages, and server functions that call managers |

`web` and `worker` start only after `startup` succeeds. `skippy-web` also holds layout prototypes, under `/prototypes`.

## How a request flows

1. A route's `loader` in `20_Apps/skippy-web/src/routes` calls a server function.
2. The server function, in `20_Apps/skippy-web/src/server`, is a **client**. It runs one Effect on the app's `Client.runtime` (`src/server/runtime.ts`), which lets it call only managers.
3. The manager does the work through engines, ResourceAccess and utilities.
4. The page is rendered on the server, so its data is in the initial HTML.
5. Work that should happen later is queued as a job. `20_Apps/skippy-worker` picks it up and hands it to the manager it targets, often a durable workflow. See [jobs](building-services.md#jobs) and [durable workflows](building-services.md#durable-workflows).

The runtimes are built on `RuntimeLayer` from `40_Ifx/service-ifx`, which supplies configuration, logging and OpenTelemetry export. Under Aspire, traces, metrics and logs appear in the dashboard; elsewhere, telemetry is off. Data is in Postgres, and photos in an S3-compatible bucket (Garage, run by Aspire locally); before the apps start, `20_Apps/skippy-cli` runs `skippy startup`, which brings it up to date. See [persistence.md](persistence.md).

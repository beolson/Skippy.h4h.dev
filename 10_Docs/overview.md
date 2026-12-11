# Overview

Skippy is a web app built from a small stack: TanStack Start for the web, Effect for logic, Postgres for data, Vite+ as the toolchain and Aspire to run everything locally.

## Layers

| Folder              | Contains                                                 | May import                    |
| ------------------- | -------------------------------------------------------- | ----------------------------- |
| `20_Apps`           | Runnable things: apps, background workers, scripts       | `30_Packages`, `40_Ifx`       |
| `30_Packages`       | Business logic, written as Effect services               | other `30_Packages`, `40_Ifx` |
| `40_Ifx`            | Internal framework that knows nothing about the business | other `40_Ifx`                |
| `50_Infrastructure` | The Aspire apphost                                       | nothing in the workspace      |
| `60_UAT`            | Playwright tests that exercise the running app           | nothing in the workspace      |

Nothing imports an app, and packages never form a cycle.

## Business logic

Business logic is built from managers, engines, ResourceAccess and utilities, each with its own contract package. `40_Ifx/service-ifx` enforces which may call which, and how they are named. Read [system-taxonomy.md](system-taxonomy.md) first. To see them as diagrams, run `just map` ([service-map.md](service-map.md)).

## How a request flows

1. The route loader in `20_Apps/skippy-web/src/routes/index.tsx` calls a server function.
2. The server function in `20_Apps/skippy-web/src/server/welcomes.ts` is a **client**. It runs one Effect on the app's `Client.runtime`, which lets it call only managers.
3. `WelcomeManager` (`30_Packages/10-skippy-welcome-manager`) does the work through engines, a utility and a ResourceAccess.
4. The page is rendered on the server, so the welcome is in the initial HTML.
5. A slow welcome is queued as a delivery job. `20_Apps/skippy-worker` picks it up and `DeliveryManager` delivers it in a durable workflow. See [workflows.md](workflows.md).

The runtimes are built on `RuntimeLayer` from `40_Ifx/service-ifx`, which supplies configuration, logging and OpenTelemetry export. Under Aspire, traces, metrics and logs appear in the dashboard; elsewhere, telemetry is off. Data is in Postgres; before the apps start, `20_Apps/skippy-cli` runs `skippy startup`, which brings it up to date. See [persistence.md](persistence.md).

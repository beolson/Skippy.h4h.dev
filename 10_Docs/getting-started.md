# Getting started

## Prerequisites

Install [Vite+](https://viteplus.dev/guide/) (`vp`), [just](https://just.systems/), the [Aspire CLI](https://aspire.dev/get-started/install-cli/) and Git, plus a container runtime (Docker or Podman) for Postgres. Run `aspire doctor` to check your machine.

## First run

```bash
just setup
just dev
```

`just dev` prints a link to the Aspire dashboard. It starts `postgres`, runs `migrate`, then starts `worker` and `web`. Open `web` from the dashboard; Aspire picks its port.

## Commands

| Command                   | Does                                                                             |
| ------------------------- | -------------------------------------------------------------------------------- |
| `just`                    | List recipes                                                                     |
| `just setup`              | Install dependencies, the Git hook and Playwright browsers; restore the apphost  |
| `just dev`                | Start the whole app through Aspire                                               |
| `just check`              | Verify format, lint and types                                                    |
| `just fix`                | Auto-fix format and lint                                                         |
| `just test`               | Run Vitest in every package                                                      |
| `just uat`                | Start Aspire, run Playwright, then stop Aspire                                   |
| `just build`              | Production build                                                                 |
| `just ci`                 | `check`, `test` and `build`                                                      |
| `just db-generate <name>` | Write a Drizzle migration from schema changes                                    |
| `just startup`            | Run the system startup tasks (such as migrations) against `DB_URI`               |
| `just map`                | Serve diagrams of the services and schema (see [service-map.md](service-map.md)) |
| `just map-json [out]`     | Write the service map as JSON                                                    |

`just uat` stops the apphost when it finishes, so stop `just dev` before running it.

## Configuration

| Variable    | Default       | Does                     |
| ----------- | ------------- | ------------------------ |
| `LOG_LEVEL` | `Info`        | Minimum Effect log level |
| `DB_URI`    | set by Aspire | Postgres connection URI  |

Add a UI component from the repo root with the shadcn CLI: `cd 20_Apps/skippy-web && vpx shadcn@latest add <component>`. It lands in `40_Ifx/skippy-ui`.

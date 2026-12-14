# Getting started

## Prerequisites

Install [Vite+](https://viteplus.dev/guide/) (`vp`), [just](https://just.systems/), the [Aspire CLI](https://aspire.dev/get-started/install-cli/) and Git, plus a container runtime (Docker or Podman) for Postgres. Run `aspire doctor` to check your machine.

## First run

```bash
just setup
just dev
```

`just dev` prints a link to the Aspire dashboard. It starts `postgres`, runs `startup` (migrations), then starts `worker` and `web`. Open `web` from the dashboard; Aspire picks its port.

Then read [overview.md](overview.md), [system-taxonomy.md](system-taxonomy.md) and [building-services.md](building-services.md).

## Commands

| Command                             | Does                                                                              |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| `just`                              | List recipes                                                                      |
| `just setup`                        | Install dependencies, the Git hook and Playwright browsers; restore the apphost   |
| `just dev`                          | Start the whole app through Aspire                                                |
| `just check`                        | Verify format, lint, types and the system-map rules                               |
| `just fix`                          | Auto-fix format and lint                                                          |
| `just test`                         | Run Vitest in every package                                                       |
| `just uat`                          | Start Aspire, run Playwright, then stop Aspire                                    |
| `just build`                        | Production build                                                                  |
| `just ci`                           | `check`, `test` and `build`                                                       |
| `just db-generate <package> <name>` | Write a Drizzle migration from a package's schema changes                         |
| `just startup`                      | Run the system startup tasks (such as migrations) against `DB_URI`                |
| `just map`                          | Serve diagrams of the services and schema (see [system-map.md](system-map.md))    |
| `just map-json [out]`               | Write the system map as JSON                                                      |
| `just design <file>`                | List what a design still needs built (see [designs/README.md](designs/README.md)) |

`just uat` stops the apphost when it finishes, so stop `just dev` before running it.

## Configuration

| Variable    | Default       | Does                     |
| ----------- | ------------- | ------------------------ |
| `LOG_LEVEL` | `Info`        | Minimum Effect log level |
| `DB_URI`    | set by Aspire | Postgres connection URI  |

The calendar's secrets (the credentials key, which Aspire generates, and the optional Google OAuth client) and what each member provides to link iCloud are in [SystemSetup.md](../SystemSetup.md).

Sign-in is with Entra once its app registration is set up ([features/sign-in.md](features/sign-in.md)). Until then, and in UAT, the sign-in page offers **Dev sign-in**: enter `uat-manager@skippy.test` (or your `bootstrap-manager-email`) to come in as a manager, then add members on the **Household** page and sign in as their emails.

Add a UI component from the repo root with the shadcn CLI: `cd 20_Apps/skippy-web && vpx shadcn@latest add <component>`. It lands in `40_Ifx/skippy-ui`.

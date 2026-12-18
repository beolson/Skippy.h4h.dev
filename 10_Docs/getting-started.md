# Getting started

## Prerequisites

Install [Vite+](https://viteplus.dev/guide/) (`vp`), [just](https://just.systems/), the [Aspire CLI](https://aspire.dev/get-started/install-cli/) and Git, plus a container runtime (Docker or Podman) for Postgres. Run `aspire doctor` to check your machine.

## First run

```bash
just setup
just dev
```

`just dev` prints a link to the Aspire dashboard. It starts `postgres`, runs `startup` (migrations), then starts `worker` and `web`. Open `web` from the dashboard; Aspire picks its port.

Then read [overview.md](overview.md), the [system design rules](../.agents/skills/system-design-rules/SKILL.md) and [building-services.md](building-services.md).

## Commands

| Command                             | Does                                                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `just`                              | List recipes                                                                                                      |
| `just setup`                        | Install dependencies, the Git hook and Playwright browsers; restore the apphost                                   |
| `just dev`                          | Start the whole app through Aspire                                                                                |
| `just check`                        | Verify format, lint, types and the system-map rules                                                               |
| `just fix`                          | Auto-fix format and lint                                                                                          |
| `just test`                         | Run Vitest in every package                                                                                       |
| `just uat`                          | Start Aspire, run Playwright, then stop Aspire                                                                    |
| `just build`                        | Production build                                                                                                  |
| `just ci`                           | `check`, `test` and `build`                                                                                       |
| `just db-generate <package> <name>` | Write a Drizzle migration from a package's schema changes                                                         |
| `just startup`                      | Run the system startup tasks (such as migrations) against `DB_URI`                                                |
| `just db-reset`                     | Stop the app and delete the local database and photos, after asking                                               |
| `just map`                          | Serve diagrams of the services and schema (see [system-map.md](system-map.md))                                    |
| `just map-json [out]`               | Write the system map as JSON                                                                                      |
| `just design <file>`                | List what a design still needs built (see [Feature-Dev-Process.md](../Feature-Dev-Process.md))                    |
| `just entra setup\|teardown`        | Set up or remove sign-in in the Entra tenant (see [features/sign-in/README.md](features/sign-in/README.md#setup)) |

`just uat` stops the apphost when it finishes, so stop `just dev` before running it.

## Configuration

Secrets and environment variables are all in [SystemSetup.md](../SystemSetup.md). None is needed for a first run: without Entra, and always in UAT, the sign-in page offers **Dev sign-in** ([features/sign-in/README.md](features/sign-in/README.md#without-entra-dev-sign-in)).

Add a UI component from the repo root with the shadcn CLI: `cd 20_Apps/skippy-web && vpx shadcn@latest add <component>`. It lands in `40_Ifx/skippy-ui`.

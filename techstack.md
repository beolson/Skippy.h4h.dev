# Tech stack scaffold spec

Instructions for an agent scaffolding a new project. Drop this file into an empty repo and say: **"Scaffold this project from techstack.md."**

- **MUST / NEVER** are firm rules. Don't substitute another tool without the user's approval.
- Build the [default scaffold](#4-default-scaffold) and nothing more. [Optional features](#6-optional-features) are added only when the user asks.
- Version numbers here were seen on 2026-12-11. They explain decisions; they are **not** pins.

## 1. Before you start

1. **Ask for the project name** if you don't have it. It becomes the package scope: `@<project>/<name>`.
2. **Check the tools:** `vp`, `just`, `aspire` and `git` are required; a container runtime is needed only for Postgres. Run `aspire doctor`. If something is missing, tell the user how to install it.
3. **Research every tool you are about to use.** On the web, look up its current stable version, official setup guide and breaking changes. Prefer docs bundled with the tool, since they match the installed version:
   - Aspire: `aspire docs search <query>`
   - Effect: `node_modules/effect/ai-docs/`
   - eve: `node_modules/eve/docs/`
   - CLIs: `--help`
4. **Choose versions:** latest stable, except for the two approved pre-releases below. Put shared versions in the pnpm catalog and commit the lockfile.
5. If research contradicts this file, follow the current docs on *how* to do something. If it would change *which* tool is used or a MUST/NEVER rule, ask the user.

| Approved pre-release | Why | Drop the exception when |
|---|---|---|
| UI SDK (`@ui-sdk/*`) | Only beta releases exist | It reaches stable |
| Drizzle 1.0 (`drizzle-orm`, `drizzle-kit`) | Native Effect 4 support isn't in stable 0.x | 1.0 reaches stable |

Pin these two to exact versions, without `^`.

## 2. The stack

| Concern | Use | Never use |
|---|---|---|
| Commands | `just` | Undocumented commands or package scripts as the user-facing interface |
| Toolchain and monorepo | Vite+ (`vp`), with pnpm under it | Turborepo, Nx, ESLint, Prettier, Biome, Jest |
| Web | TanStack Start (React), SSR on | SPA mode, Next.js |
| UI | Tailwind and shadcn on the **UI SDK** base | Radix, Base UI, React Aria |
| Logic | Effect 4 | Effect 3 packages |
| Unit tests | Vitest through `vp test` | |
| UAT | Playwright | |
| Local orchestration | Aspire with a **TypeScript** apphost | C# apphost, Docker Compose |

## 3. Repo layout

| Folder | Contains |
|---|---|
| `10_Docs` | Project documentation |
| `20_Apps` | Runnable things: apps, background workers, scripts |
| `30_Packages` | Reusable business logic, written as Effect services |
| `40_Ifx` | Internal framework: packages that support the architecture and know nothing about the business |
| `50_Infrastructure` | The Aspire apphost, plus IaC if deployment is requested |
| `60_UAT` | Playwright tests |

### Dependency rules

- `20_Apps` may import `30_Packages` and `40_Ifx`.
- `30_Packages` may import other `30_Packages` and `40_Ifx`.
- `40_Ifx` may import only other `40_Ifx`.
- `50_Infrastructure` and `60_UAT` import no workspace packages. UAT exercises the running app from outside.
- Apps NEVER import other apps, and nothing imports an app.
- Package dependency cycles are NEVER allowed.

### Where does new code go?

1. Does it run on its own? → `20_Apps`
2. Is it business logic? → `30_Packages`
3. Could it be copied into an unrelated project unchanged? → `40_Ifx`

## 4. Default scaffold

A thin slice with every layer wired up and one trivial example:

```text
/
├── justfile
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.json
├── vite.config.ts            # vp: fmt, lint, staged, run
├── 10_Docs/
│   ├── overview.md           # what this is and how the layers fit
│   └── getting-started.md    # prerequisites and just commands
├── 20_Apps/
│   └── web/                  # @<project>/web: one page, one server function
├── 30_Packages/
│   └── core/                 # @<project>/core: Greeting service and its test
├── 40_Ifx/
│   ├── effect/               # @<project>/effect: runtime, config, logging, telemetry
│   └── ui/                   # @<project>/ui: shadcn components and styles
├── 50_Infrastructure/
│   └── apphost/              # apphost.mts: starts web
└── 60_UAT/                   # @<project>/uat: one smoke test
```

Initialize git if needed. NEVER overwrite files that already exist without asking, and don't commit unless asked.

### Step 1: workspace root

Generate a donor outside the repo, then copy in only its root config:

```bash
vp create vite:monorepo --no-interactive --directory <temp-dir> --package-manager pnpm --no-git --no-hooks --no-agent --no-editor
```

- Drop its sample `apps/` and `packages/`, its package scripts, and any vendor lint preset (the current template adds `@cloudflare/oxlint-config`).
- Keep the catalog, the `vite` override and type checking in lint. Set the workspace folders:

```yaml
packages:
  - 20_Apps/*
  - 30_Packages/*
  - 40_Ifx/*
  - 50_Infrastructure/apphost
  - 60_UAT
```

- Add the pre-commit config to the root `vite.config.ts`, then install the hook with `vp config --hooks --no-agent`:

```ts
staged: { "*": "vp check --fix" },
```

- Ignore generated files in both git and `vp check`: `.aspire/`, `.output/`, `routeTree.gen.ts`, Playwright reports.

### Step 2: web and UI

Generate a second donor outside the repo:

```bash
vpx shadcn@latest init --template start --base ui-sdk --monorepo --name <temp-name> --defaults --yes
```

- Move its `apps/web` to `20_Apps/web` and `packages/ui` to `40_Ifx/ui`.
- Rename `@workspace/ui` to `@<project>/ui` everywhere, and fix the relative paths in both `components.json` files and in the Tailwind CSS `@source` lines.
- Remove everything that duplicates Vite+: Turborepo, ESLint and Prettier config, scripts and dependencies.
- Replace `latest` and duplicated versions with `catalog:`. Use the Vite and TypeScript versions from the Vite+ catalog.
- Check that `components.json` has a `ui-sdk-*` style and that no Radix or Base UI package is installed. Other add commands inherit this base.
- Add the Nitro Vite plugin to `web` and keep SSR on, so the build produces `.output/server/index.mjs`.

### Step 3: Effect runtime and core logic

`40_Ifx/effect` provides the shared runtime layer:

- Typed configuration through Effect `Config`
- Logging
- OpenTelemetry export from `effect/observability`, using the `OTEL_*` variables that Aspire sets. Make sure the exporter and the Aspire dashboard use the same protocol (Effect exports over **HTTP**). When the variables are absent, such as in unit tests, telemetry is off.

`30_Packages/core` holds a sample `Greeting` service and a Vitest test that needs no web server. See [Effect rules](#5-coding-rules).

The web page calls `Greeting` in-process: route loader → server function → Effect service.

### Step 4: Aspire apphost

```bash
cd 50_Infrastructure/apphost
aspire init --language typescript --suppress-agent-init --non-interactive
```

- Clean up what it generates so it fits the workspace: use pnpm, delete `package-lock.json`, and remove ESLint and nodemon. Keep `aspire.config.json` and `.aspire/` handling as generated.
- Register `web` with `addViteApp`, using pnpm and an external HTTP endpoint. Name the resource `web`; the `just` recipes rely on it.
- `web` MUST use the port Aspire assigns. Remove any hardcoded `--port`.

### Step 5: UAT

`60_UAT` holds one Playwright smoke test. It opens the home page, checks the greeting, and checks that the greeting is in the **initial HTML response**, which proves SSR works. Read the base URL from an environment variable.

### Step 6: justfile

`just` is the only thing people and agents type. Recipes are thin wrappers around `vp`, `aspire` and Playwright.

| Recipe | Does |
|---|---|
| `just` | List recipes |
| `just setup` | Install dependencies, the Git hook and Playwright browsers; restore the apphost |
| `just dev` | Start the whole app through Aspire |
| `just check` | Verify format, lint and types |
| `just fix` | Auto-fix format and lint |
| `just test` | Run Vitest in every package |
| `just uat` | Start Aspire, wait for `web`, run Playwright, then always stop Aspire |
| `just build` | Production build |
| `just ci` | `check`, `test` and `build` |

```just
set shell := ["bash", "-euo", "pipefail", "-c"]

apphost := "50_Infrastructure/apphost/apphost.mts"

default:
    @just --list

dev:
    aspire run --apphost {{ apphost }}

check:
    vp check

fix:
    vp check --fix

test:
    vp run -r test

build:
    vp run -r build

ci: check test build
```

For `just uat`, use `aspire start`, `aspire wait web` and `aspire stop`, each with `--apphost`. It MUST stop the apphost even when tests fail, and MUST return Playwright's exit code.

### Definition of done

Run these yourself and fix any failure. Don't report success otherwise.

- [ ] `just setup` works from a clean clone
- [ ] `just ci` passes
- [ ] `just uat` passes, and leaves nothing running
- [ ] `just dev` shows `web` healthy, with a trace from the Effect service in the Aspire dashboard
- [ ] The dependency rules hold
- [ ] No optional feature was added without being requested

Then report what was created, the versions chosen, and anything that differs from this spec.

## 5. Coding rules

**Apps contain no business logic.** Server functions validate input, run one Effect, and map the result. Anything more belongs in `30_Packages`.

```ts
// 30_Packages/core/src/greeting.ts
import { Context, Effect, Layer } from "effect";

export class Greeting extends Context.Service<
  Greeting,
  { greet(name: string): Effect.Effect<string> }
>()("@<project>/core/Greeting") {
  static readonly layer = Layer.succeed(Greeting, {
    greet: Effect.fn("Greeting.greet")(function* (name: string) {
      return `Hello, ${name}!`;
    }),
  });
}
```

```ts
// 20_Apps/web/src/server/greeting.ts
import { createServerFn } from "@tanstack/react-start";
import { Greeting } from "@<project>/core";
import { Effect } from "effect";
import { runtime } from "./runtime";

export const getGreeting = createServerFn().handler(() =>
  runtime.runPromise(Effect.flatMap(Greeting, (greeting) => greeting.greet("world"))),
);
```

`runtime` is one `ManagedRuntime` per app, built from the `40_Ifx/effect` layer plus the services the app uses.

- Each package exposes its services and layers. Only apps assemble layers and run Effects; packages NEVER call `runPromise`.
- Expected failures are typed errors. NEVER throw for them.
- Read configuration through Effect `Config`, NEVER `process.env` in business logic.
- Use Effect `Schema` to validate external input.
- Server-only code MUST NOT reach the browser bundle. Client components import only types from `30_Packages`.
- Import test helpers through Vite+ (`vite-plus/test`), which its lint rules require. Check that `@effect/vitest` is compatible before adding it.
- Add shadcn components to `40_Ifx/ui` with the shadcn CLI. Don't handwrite one that shadcn provides.
- Every new runnable app is registered in the apphost.

## 6. Optional features

Add these **only when the user asks**. Each one also gets tests, a short page in `10_Docs`, and any `just` recipes it needs.

| The user asks for | Add | Ask first | Also needs |
|---|---|---|---|
| Sign-in, users, permissions | [Auth](#auth) | | |
| A database, saved data | [Persistence](#persistence) | | |
| Workflows, durable or long-running jobs | [Workflows](#workflows) | | Persistence |
| AI agents | [Agents](#agents) | Which model provider? | Postgres |
| Deployment, hosting, IaC | [Deployment](#deployment) | Azure or local k8s? | |

### Auth

Microsoft **Entra ID**, single tenant, signed in on the server. People from outside the organization (such as a household's members) are **B2B guests** of the tenant, invited by the app through Microsoft Graph, and may sign in with Google through the tenant's Google federation.

- The TanStack Start server runs the OIDC authorization code flow with PKCE as a confidential client. Research the current recommended library.
- Tokens stay on the server. The browser gets only an `HttpOnly`, `Secure`, `SameSite=Lax` session cookie. NEVER use MSAL in the browser.
- Every page and server function requires sign-in unless explicitly marked public. Check on the server for each one; a route guard alone doesn't protect server functions.
- Permissions come from Entra **app roles**, unless the app's own users manage them: then they are business data, kept by a ResourceAccess (in Skippy, a member's `role`).
- `40_Ifx/auth` holds the OIDC client and the sealed session cookie. `30_Packages` never sees tokens or cookies: the client passes the signed-in user's id to the manager as an argument (contract methods can't require a `CurrentUser` service, since they must return `Effect<A, E, never>`).
- Give Entra IDs and secrets to the app as Aspire parameters. NEVER commit secrets.
- Document the Entra app registration steps in `10_Docs`.
- UAT needs a test sign-in that cannot be enabled in production.

A separate customer tenant (Entra External ID) is out of scope. Ask the user if it comes up.

### Persistence

**Drizzle on PostgreSQL** through its native Effect driver. Don't ask which database; SQL Server is out of scope for now.

- `40_Ifx/db` holds the connection layer, using `drizzle-orm/effect-postgres` and `@effect/sql-pg`. NEVER use `@effect/sql-drizzle`, which is for Effect 3.
- Check the driver's documented column-type limits before designing a schema. In rc.6, for example, it can't read `vector` or `enum[]` columns.
- Tables and repository services live in the `30_Packages` package that owns the data.
- Postgres runs as an Aspire resource with a persistent volume (`aspire add postgresql`). The app gets its connection from Aspire and waits for the database to be ready.
- Use committed migration files. NEVER push schema changes directly.
- Add `just db-generate` and `just db-migrate`.

### Workflows

Effect's built-in **`effect/workflow`**. NEVER use the separate `@effect/workflow` or `@effect/cluster` packages, which are for Effect 3.

- Workflow definitions live in `30_Packages`.
- They run in their own app, `20_Apps/worker`, registered in the apphost, so web restarts don't interrupt them.
- Use the cluster workflow engine (`effect/cluster`) with its state in Postgres. NEVER use in-memory storage outside tests.
- Put side effects in activities, and make activities safe to retry.
- The API is marked unstable, so check the docs for the installed version.

### Agents

Vercel **eve**, self-hosted.

**Ask which model provider to use.** Offer Microsoft Foundry first, then Vercel AI Gateway, then a direct provider such as Anthropic or OpenAI.

- Create the agent as its own app, `20_Apps/agent`, using `eve init <name> --non-interactive`, then fit it to the workspace. Read the docs bundled with the installed version first.
- Register it in the apphost as its own service. eve's TanStack plugin doesn't include the agent in self-hosted builds, so don't rely on it.
- Agent tools are thin wrappers that call `30_Packages` services in-process.
- Store state in Postgres with `@workflow/world-postgres`, in its own database, on a version that matches eve. Add its `bootstrap` step to the setup recipes.
- Forward both `/eve/` and `/.well-known/workflow/` through the web origin. Without the second, agent runs stall.
- Replace the generated placeholder authorization before exposing the agent. With Auth enabled, require the signed-in user.
- Choose a sandbox explicitly if the agent runs shell or file tools. NEVER use the Vercel sandbox unless asked.

Use eve for AI agents and `effect/workflow` for ordinary business processes.

### Deployment

**Ask: Azure or local Kubernetes?** Don't add CI/CD pipelines unless asked.

- The Aspire apphost is the source of truth. Generate deployment output from it with `aspire publish` and `aspire deploy`, and keep any IaC in `50_Infrastructure`.
- Publish `web` with `publishAsNodeServer`, using the Nitro output.
- **Azure:** Azure Container Apps, managed identity in place of secrets wherever possible, and Azure Database for PostgreSQL if Persistence is enabled.
- **Local k8s:** Aspire's Kubernetes support. Ask which cluster if it isn't clear from the current context.
- Add `just deploy` and `just destroy`. NEVER run either without the user's explicit approval.

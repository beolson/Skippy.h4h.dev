# Tech stack

The tools Skippy is built on, and the ones it doesn't use. **MUST / NEVER** are firm rules: don't substitute another tool without the user's approval. How the repo is laid out is in [10_Docs/overview.md](10_Docs/overview.md); how services are built is in [10_Docs/building-services.md](10_Docs/building-services.md).

## The stack

| Concern | Use | Never use |
|---|---|---|
| Commands | `just` | Undocumented commands or package scripts as the user-facing interface |
| Toolchain and monorepo | Vite+ (`vp`), with pnpm under it | Turborepo, Nx, ESLint, Prettier, Biome, Jest |
| Web | TanStack Start (React), SSR on | SPA mode, Next.js |
| UI | Tailwind and shadcn on the **UI SDK** base | Radix, Base UI, React Aria |
| Logic | Effect 4 | Effect 3 packages (`@effect/sql-drizzle`, `@effect/workflow`, `@effect/cluster`) |
| Unit tests | Vitest through `vp test` | |
| UAT | Playwright | |
| Local orchestration | Aspire with a **TypeScript** apphost | C# apphost, Docker Compose |
| Database | PostgreSQL through Drizzle's native Effect driver (`drizzle-orm/effect-postgres`, `@effect/sql-pg`) | SQL Server (out of scope for now) |
| Durable work | `effect/workflow` on the cluster engine, state in Postgres | In-memory storage outside tests |
| Sign-in | Microsoft Entra ID, single tenant, OIDC on the server; outsiders are B2B guests | MSAL in the browser; a separate External ID tenant |

## Versions

Use the latest stable version, put shared versions in the pnpm catalog, and commit the lockfile. Prefer docs bundled with a tool, since they match the installed version: `aspire docs search <query>`, `node_modules/effect/ai-docs/`, a CLI's `--help`.

| Approved pre-release | Why | Drop the exception when |
|---|---|---|
| UI SDK (`@ui-sdk/*`) | Only beta releases exist | It reaches stable |
| Drizzle 1.0 (`drizzle-orm`, `drizzle-kit`) | Native Effect 4 support isn't in stable 0.x | 1.0 reaches stable |

Pin these two to exact versions, without `^`.

## Coding rules

- Only apps assemble layers and run Effects; packages NEVER call `runPromise`.
- Expected failures are typed errors. NEVER throw for them.
- Read configuration through Effect `Config`, NEVER `process.env` in business logic.
- Use Effect `Schema` to validate external input.
- Server-only code MUST NOT reach the browser bundle. Client components import only types from `30_Packages`.
- Import test helpers through Vite+ (`vite-plus/test`), which its lint rules require. Check that `@effect/vitest` is compatible before adding it.
- Add shadcn components with the shadcn CLI. Don't handwrite one that shadcn provides.
- Every new runnable app is registered in the apphost, and uses the port Aspire assigns.
- Tokens stay on the server; the browser gets only an `HttpOnly`, `Secure`, `SameSite=Lax` session cookie. Every page and server function requires sign-in unless explicitly marked public, checked on the server.
- Secrets go to the apps as Aspire parameters. NEVER commit secrets.

## Not yet in use

When the user asks for these, use:

- **AI agents:** Vercel **eve**, self-hosted, as its own app in `20_Apps`, registered in the apphost; its tools call `30_Packages` services in-process. Ask which model provider (Microsoft Foundry first, then Vercel AI Gateway, then a direct provider).
- **Deployment:** ask Azure or local Kubernetes. The apphost is the source of truth (`aspire publish`, `aspire deploy`), IaC in `50_Infrastructure`. Azure means Container Apps, managed identity and Azure Database for PostgreSQL. Add `just deploy` and `just destroy`, and NEVER run either without the user's explicit approval.

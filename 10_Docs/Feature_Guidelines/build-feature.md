# Guidelines for build-feature

- **Services:** follow [building-services.md](../building-services.md), in its order of work. **Tables:** [persistence.md](../persistence.md) and the [data guidelines](../System_Design_Guidelines/data.md).
- **Migrations:** `just db-generate <package> <name>`. Never change a schema without one.
- **Screens:** pages are in `20_Apps/skippy-web/src/routes`, and the server functions they call in `src/server`. Every page and server function requires sign-in, checked on the server.
- **End-to-end tests:** a new use case that a user can see gets a Playwright test in `60_UAT/tests`. The database outlives a run, so use unique names. `sign-in.ts` there has the helpers for signing in and for pages that haven't hydrated yet.
- **Lint:** `just ci` passes with warnings, so settle those in the feature's code before the build is finished.
- **Setup outside the repo:** a `just` recipe with `setup` and `teardown`, like `just entra`. Manual steps go in [SystemSetup.md](../../SystemSetup.md). Secrets are Aspire parameters, and never go through a pipe or the terminal.

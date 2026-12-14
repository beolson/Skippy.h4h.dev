# Skippy

## Git workflow

- Never commit to `main` directly. Always create a feature branch from an up-to-date `main`, commit there, push it, and open a pull request into `main`.
- Branch names: kebab case, with a short prefix for the kind of change (`feature/`, `fix/`, `docs/`, `chore/`), e.g. `feature/startup-manager`.
- Run `just ci` before pushing. Run `just uat` too when a change touches apps, the apphost or anything a running system depends on.

## Where to start

- [10_Docs/system-taxonomy.md](10_Docs/system-taxonomy.md): the service layers, what volatility each encapsulates, who may call whom, and naming. Read it before adding or changing a service.
- [10_Docs/building-services.md](10_Docs/building-services.md): how to add a service: its packages, contract, implementation, tests, wiring into the apps, tables and migrations, jobs and workflows.
- [10_Docs/overview.md](10_Docs/overview.md) and [10_Docs/getting-started.md](10_Docs/getting-started.md): the repo layout and the `just` commands.
- [10_Docs/system-map.md](10_Docs/system-map.md): `just map` draws the services, their call chains and the schema.
- [Feature-Dev-Process.md](Feature-Dev-Process.md): how a feature goes from functional requirements through UI design, technical design, build and review to an as-is doc. Follow it for any new feature, through the `feature-requirements`, `feature-ui-design`, `feature-design`, `feature-build` and `feature-closeout` skills.
- [10_Docs/designs/README.md](10_Docs/designs/README.md): to propose new or changed services, contracts or tables, write a design and review it with the user in `just map` before implementing it.
- [techstack.md](techstack.md): the chosen stack.

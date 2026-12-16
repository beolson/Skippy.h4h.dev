# Skippy

## Git workflow

- Never commit to `main` directly. Always create a feature branch from an up-to-date `main`, commit there, push it, and open a pull request into `main`.
- Branch names: kebab case, with a short prefix for the kind of change (`feature/`, `fix/`, `docs/`, `chore/`), e.g. `feature/startup-manager`.
- Run `just ci` before pushing. Run `just uat` too when a change touches apps, the apphost or anything a running system depends on.

## Where to start

- The [system-design-rules](.agents/skills/system-design-rules/SKILL.md) skill: the service layers, what volatility each encapsulates, who may call whom, and naming. [10_Docs/System_Design_Guidelines/](10_Docs/System_Design_Guidelines/) adds Skippy's own decisions: [services](10_Docs/System_Design_Guidelines/services.md) and [data](10_Docs/System_Design_Guidelines/data.md). Read both before adding or changing a service or a table.
- [10_Docs/building-services.md](10_Docs/building-services.md): how to add a service: its packages, contract, implementation, tests, wiring into the apps, jobs and workflows.
- [10_Docs/persistence.md](10_Docs/persistence.md): how tables are built, migrated and connected, and startup.
- [10_Docs/overview.md](10_Docs/overview.md) and [10_Docs/getting-started.md](10_Docs/getting-started.md): the repo layout and the `just` commands.
- [10_Docs/system-map.md](10_Docs/system-map.md): `just map` draws the services, their call chains and the schema, and shows designs.
- [Feature-Dev-Process.md](Feature-Dev-Process.md): the seven steps from an idea to `main`, each a skill: `/define-feature`, `/design-feature-system`, `/design-feature-ui` (optional), `/build-feature`, `/verify-feature`, `/retro-feature` and `/release-feature`. Follow it for any new feature, and for any new or changed services, contracts or tables. [10_Docs/Feature_Guidelines/](10_Docs/Feature_Guidelines/) holds what those steps need to know about Skippy.
- [SystemSetup.md](SystemSetup.md): secrets, accounts and every environment variable.
- [techstack.md](techstack.md): the tools we use and don't, and the coding rules.

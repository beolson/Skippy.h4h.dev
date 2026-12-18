# Project guidelines

What every step of the [feature process](../../Feature-Dev-Process.md) needs to know about Skippy. A file beside this one, named after a skill, adds what only that step needs.

## Where things are

- **Git rules:** [CLAUDE.md](../../CLAUDE.md#git-workflow). One branch, `feature/<feature>`, and one pull request per feature.
- **A feature's docs:** `10_Docs/features/<feature>/`: its requirements, designs, verification and, once built, its `README.md`. They stay after release.
- **Layout and how a request flows:** [overview.md](../overview.md). **Tools and coding rules:** [techstack.md](../../techstack.md).
- **Secrets, accounts and environment variables:** [SystemSetup.md](../../SystemSetup.md).

## Commands

| Command              | For                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| `just ci`            | Checks, unit tests and build. Run it before every push                                                 |
| `just uat`           | Starts the whole app, runs the Playwright tests in `60_UAT`, then stops it                             |
| `just dev`           | Runs the whole app for trying things out. It prints a link to the dashboard, which has `web`'s address |
| `just design <file>` | The design check                                                                                       |
| `just map`           | The system map                                                                                         |

A new worktree needs `just setup` first, or `just ci` fails on missing Aspire types.

`just uat` stops the app when it finishes, so it can't run beside `just dev`. If the user has `just dev` running, ask them to stop it, and say when they can start it again. Never skip `just uat` instead. A change to docs or designs alone doesn't need it.

## Outside services

Nothing automated ever calls a real one: the Entra tenant, Google, iCloud or mail. `just uat` runs without the Entra settings for this reason, and the code refuses obvious test addresses as a backstop.

# Feature development process

How a feature goes from an idea to `main`. You own the requirements, the approvals and the sign-off. Claude does the analysis, the design and the build. Each step is a skill in `.agents/skills`:

| Step | Skill                    | What happens                                                           | It ends when                 | Leaves in `10_Docs/features/<feature>/`        |
| ---- | ------------------------ | ---------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------- |
| 1    | `/define-feature`        | An interview settles what the feature must do                          | you confirm the requirements | `functional-requirements.md`                   |
| 2    | `/design-feature-system` | You work out the services, contracts and tables, live in the map       | you say to finalize          | `<feature>.design.json`, `system-design.md`    |
| 3    | `/design-feature-ui`     | You work out the screens on clickable prototypes. **Optional**         | you say to finalize          | `ui-design.md`                                 |
| 4    | `/build-feature`         | Claude builds it to the designs. Without step 3, Claude chooses the UI | it's built and checks pass   | the code, and corrections to the designs       |
| 5    | `/verify-feature`        | Claude tests every requirement, then you try it                        | you sign off                 | `verification.md`                              |
| 6    | `/retro-feature`         | The feature's docs match the code, lessons kept                        | you agree what was learned   | `README.md`; the design.json and prototypes go |
| 7    | `/release-feature`       | A pull request to `main`, merged when you say so                       | it is merged                 |                                                |

- **One branch per feature,** `feature/<feature>`, for every step. The skills find the feature by it.
- **Run `/clear` between steps.** Each one starts from the files, so nothing important may live only in the chat.
- **Going back is normal.** When a later step shows that an earlier one was wrong, its file is changed first, then the code.
- **The feature's folder stays.** Its requirements, designs and verification are kept up to date through every step and after release, so a later feature can read why this one works as it does. A later feature that changes it updates its requirements and README too.

Two more skills support them: [`system-design-rules`](.agents/skills/system-design-rules/SKILL.md), which says what belongs where and who may call whom, and [`system-map`](.agents/skills/system-map/SKILL.md), which reads the current system and shows proposed designs.

## What is reusable, and what is Skippy's

The skills say how the process works in any project with this layout. What is true only of Skippy is in two folders, which the skills read:

- [`10_Docs/Feature_Guidelines/`](10_Docs/Feature_Guidelines/): [`project.md`](10_Docs/Feature_Guidelines/project.md) for every step (commands, branches, docs), and one file named after each skill that needs more.
- [`10_Docs/System_Design_Guidelines/`](10_Docs/System_Design_Guidelines/): how Skippy's [services](10_Docs/System_Design_Guidelines/services.md) and [data](10_Docs/System_Design_Guidelines/data.md) are designed.

A guideline takes precedence over a skill's default. To use the process in another project, copy the skills and write that project's own guidelines. `system-design-rules` and `system-map` also need `40_Ifx/service-ifx` and `40_Ifx/system-map`.

## Why the process looks like this

Most of it answers something that went wrong while building the shared calendar:

- The first design had about 20 services, and the schema took five rounds of review over what are really standing conventions. They are now guidelines, checked before you see a design.
- Decisions were lost to `/clear`. They are now written down as they are made.
- "Is there anything else in this feature?" had no answer. Every requirement is now verified by number.
- One pull request had 131 files mixing map, framework and feature work. Tool fixes now get their own commits, and big ones their own branch.
- Setup instructions were wrong. Setup is now a script, or steps that Claude tried first.
- `just uat` sent real Entra invitations. No test may reach a real outside service now.

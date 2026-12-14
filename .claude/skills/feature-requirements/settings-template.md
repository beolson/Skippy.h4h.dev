# Feature process: <project>'s settings

We build features in steps, each run by a generic skill: `/feature-requirements`,
`/feature-ui-design`, `/feature-design`, `/feature-build` and `/feature-closeout`. This page tells
them how this project does things. Each skill reads it at the start.

## Project settings

| Setting                          | This project                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------- |
| Feature folder (work in progress)| e.g. `10_Docs/designs/<feature>/`                                            |
| As-is docs                       | e.g. `10_Docs/features/<feature>.md`, and an example to copy                |
| Branches and PRs                 | e.g. `feature/<feature>` from `main`, one PR per feature                    |
| Users and their words            | who uses the product, what they call things, on which devices               |
| Edge cases to always ask about   | the ones that matter in this domain                                          |
| Architecture                     | the docs on layers, naming, data conventions                                 |
| Technical design                 | its format and file, how it is checked, how the user reviews it             |
| UI stack                         | framework, component library, where shared components live                  |
| Prototypes                       | where prototypes go and how to open them; how to take screenshots           |
| Verify                           | the check, test and build command; the end-to-end test command              |
| End-to-end tests                 | where they live; never reaching real outside services                       |
| Logs while reviewing             | how to read the running app's logs                                           |
| Outside setup                    | scripts for setup outside the repo; where manual steps are documented       |
| Database migrations              | how they are generated and checked                                           |

## Design checklist

Standing decisions every technical design follows, so they aren't argued again in each review.

## Lessons

What went wrong in earlier features, and what the process does about it.

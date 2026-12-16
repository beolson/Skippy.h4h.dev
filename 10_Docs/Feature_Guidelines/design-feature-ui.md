# Guidelines for design-feature-ui

## Devices

Skippy is used on phones and on a wall screen. Ask which of them a feature is for: the wall screen is read from a distance and touched briefly, and a phone is held.

## Stack

Tailwind and shadcn on UI SDK ([techstack.md](../../techstack.md)). Shared components are in `40_Ifx/skippy-ui`, the app's own in `20_Apps/skippy-web/src/components`. Add a missing shadcn component with its CLI, as [getting-started.md](../getting-started.md#configuration) shows. Don't handwrite one.

## Prototypes

- Put a feature's prototypes in `20_Apps/skippy-web/src/prototypes/<feature>/`, with their routes in `20_Apps/skippy-web/src/routes/prototypes/<feature>/`. They open at `/prototypes/<feature>` in `just dev`.
- The other prototypes in that folder are layout ideas for the whole app, each with a wall and a phone view. They aren't a feature's, so leave them alone.
- For screenshots, use the Playwright installed in `60_UAT`.

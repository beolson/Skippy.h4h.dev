---
name: feature-ui-design
description: Design the screens of a Skippy feature from its functional requirements, as a written UI design and clickable prototypes with made-up data at /prototypes/<feature>, reviewed with the user before the technical design. Use when the user asks for a UI design, mockups, screens, layouts or prototypes for a feature.
---

# Feature UI design: requirements → screens → prototypes → approval

You run the UI step of [Feature-Dev-Process.md](../../../Feature-Dev-Process.md), between the
requirements and the technical design. The UI comes first because what the screens show decides
what the services must answer. **Prototypes use made-up data only**: no server functions, no
services, no database.

## 1. Read

1. `10_Docs/designs/<feature>/FunctionalRequirements.md`. If it doesn't exist, run
   `/feature-requirements` first.
2. The app as it is: `20_Apps/skippy-web/src/routes` (pages and their layout), the shared components
   in `40_Ifx/skippy-ui/src/components`, and the existing prototypes in
   `20_Apps/skippy-web/src/prototypes` (open `/prototypes` in the running app).
3. The UI choices in [techstack.md](../../../techstack.md): Tailwind and shadcn components.

## 2. Ask

At most 2 questions per round, each with a recommended answer:

- **Surfaces:** the wall screen, a phone, or both? Skippy's prototypes cover both, and they differ:
  the wall is read at a distance and touched briefly; the phone is used up close and on the go.
- **Where it lives:** a new page, a part of an existing page, or a panel or dialog?
- **Options:** one layout, or two or three alternatives to compare? Offer alternatives when the
  requirements leave the layout open.

## 3. Write the UI design

`10_Docs/designs/<feature>/UIDesign.md`:

- **Screens:** for each, its purpose, who sees it, the surface, what it shows and the actions on it.
  Name the requirements it covers (`R3`, `R7`).
- **Flows:** each main flow as numbered steps across the screens.
- **States:** for each screen, what it shows when empty, loading, failed, or refused (not allowed),
  and when the data is long. These are where designs most often fall short.
- **Words:** headings, button labels, and the messages for errors and empty states. They are part of
  the design: plain, short, in the household's words.
- **What each screen needs from the system:** the data it reads and the actions it takes, in plain
  terms. This is the input `/feature-design` turns into contracts.
- **Coverage:** every requirement that has a UI, with the screen that covers it. Flag any that has
  none.

## 4. Build the prototypes

- Put them in `20_Apps/skippy-web/src/prototypes/<feature>/`, with routes under
  `20_Apps/skippy-web/src/routes/prototypes/<feature>/`. Open them at `/prototypes/<feature>`, with
  a small index page that lists the screens and the alternatives.
- **Made-up data** in one `data.ts`, realistic enough to judge the layout, with long names, many
  events or an empty list where those matter. Let the reviewer switch states (empty, failed, a
  long list) on the page.
- **Clickable:** buttons and links move between the screens of a flow, and forms keep what is
  typed, held in local state only.
- Use the shared components in `40_Ifx/skippy-ui` and Tailwind, so the build can reuse the markup.
  When a component is missing, add it with the shadcn CLI as the techstack describes.
- **Accessible:** real buttons and labels, visible focus, and enough contrast to read at a distance
  on the wall.
- Run `just check`. Take screenshots of each screen at the wall and phone sizes with Playwright
  (`vp -C 60_UAT exec playwright …`), and look at them before showing the user.

## 5. Review

1. Tell the user what to open (`just dev`, then `/prototypes/<feature>`), with a short list of the
   screens and alternatives, and the numbered **Open questions**.
2. For each round of feedback: change the prototypes and `UIDesign.md` together, and add decisions
   to `## Decisions` in `FunctionalRequirements.md`. Push back with reasons when you disagree.
3. If the review changes a requirement, change `FunctionalRequirements.md` too, keeping the
   numbers.

## 6. Approval

The UI design is approved only when the user says so in so many words. Then:

1. Drop the alternatives that weren't chosen.
2. Commit `UIDesign.md` and the prototypes on `feature/<feature>`.
3. Next step: `/feature-design <feature>`, which reads `UIDesign.md` for what the screens need.
   `/feature-build` builds the real screens from the prototypes, and `/feature-closeout` deletes
   the prototypes once the real screens exist.

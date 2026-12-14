---
name: feature-ui-design
description: Design the screens of a feature from its functional requirements, as a written UI design and clickable prototypes with made-up data, reviewed with the user before the technical design. Use when the user asks for a UI design, mockups, screens, layouts or prototypes for a feature. Step 2 of the feature process.
---

# Feature UI design: requirements → screens → prototypes → approval

Step 2 of the feature process: requirements → UI design → technical design → build and review →
close-out. The UI comes before the technical design, because what the screens show decides what
the system must provide. **Prototypes use made-up data only**: no server calls, no services, no
database. Skip this step for a feature without screens.

## 0. Project settings

Read the project's feature-process doc: `10_Docs/feature-process.md`, or the one CLAUDE.md names.
Its **Project settings** give what this skill calls "the project's …": the feature folder, the users
and their devices, the UI stack, where prototypes go and how to open them, and how to take
screenshots. Also read the UI stack's docs in `10_Docs/` (or the techstack doc) and the app's
existing pages and shared components, so the design fits what is there.

If something this skill needs isn't in the settings, ask the user, then offer to add it to the doc.

## 1. Read

1. `<feature folder>/FunctionalRequirements.md`. If there isn't one, run `/feature-requirements`
   first.
2. The app as it is: its pages and layout, the shared components, and any earlier prototypes.

## 2. Ask

At most 2 questions per round, numbered, each with a recommended answer:

- **Devices:** which of the project's devices or surfaces this feature appears on. They differ, for
  example in viewing distance, touch, and screen size.
- **Where it lives:** a new page, part of an existing page, or a panel or dialog.
- **Options:** one layout, or two or three alternatives to compare. Offer alternatives when the
  requirements leave the layout open.

Record each answer under `## Decisions` in `FunctionalRequirements.md`.

## 3. Write the UI design

`<feature folder>/UIDesign.md`:

- **Screens:** for each, its purpose, who sees it, on which device, what it shows and its actions.
  Name the requirements it covers (`R3`, `R7`).
- **Flows:** each main flow as numbered steps across the screens.
- **States:** for each screen, what it shows when empty, loading, failed, not allowed, and with a lot
  of data. Designs most often fall short here.
- **Words:** headings, button labels, and the messages for errors and empty states, in the users'
  words. They are part of the design.
- **What each screen needs from the system:** the data it reads and the actions it takes, in plain
  terms. `/feature-design` turns this into contracts.
- **Coverage:** every requirement that has a UI, with the screen that covers it. Flag any that has
  none.

## 4. Build the prototypes

- Put them where the project settings say, with an index page that lists the screens and the
  alternatives.
- **Made-up data** in one place, realistic enough to judge the layout: long names, many items, and
  an empty list where those matter. Let the reviewer switch states on the page.
- **Clickable:** buttons and links move through each flow, and forms keep what is typed, in local
  state only.
- Use the project's shared components and UI stack, so the build can reuse the markup. Add a missing
  component the way the project's UI stack does.
- **Accessible:** real buttons and labels, visible focus, and enough contrast for the device.
- Run the project's check command. Take screenshots of each screen at each device's size and look
  at them yourself before showing the user.

## 5. Review

1. Tell the user how to open the prototypes, with a short list of the screens and alternatives, and
   numbered **Open questions**.
2. For each round of feedback, change the prototypes and `UIDesign.md` together, and add decisions
   to `## Decisions`. When you disagree, say why.
3. If the review changes a requirement, change `FunctionalRequirements.md` too, keeping the
   numbers.

## 6. Approval

The UI design is approved only when the user says so in so many words. Then:

1. Drop the alternatives that weren't chosen.
2. Commit `UIDesign.md` and the prototypes on the feature branch.
3. Next: `/feature-design <feature>`. Suggest `/clear` first. The build turns the prototypes into
   real screens, and close-out deletes the prototypes.

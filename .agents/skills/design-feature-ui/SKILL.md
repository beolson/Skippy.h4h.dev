---
name: design-feature-ui
description: Design a feature's screens with the user - interview on layout and flow, build clickable prototypes with made-up data, refine them live, and write an approved ui-design.md for the build to follow. Optional step between design-feature-system and build-feature. Use whenever the user wants a UI design, mockups, wireframes, prototypes, screens or layouts for a feature, wants to see how it would look before it is built, or wants to revise such a design. Not for changing the look of screens that are already built.
---

# Design the UI for a feature

Work out with the user what people see and do on screen, using prototypes they can click. A layout is much cheaper to change here than after it is built on real data.

This step is optional. Without it, `build-feature` chooses the UI itself, so it earns its time when a feature has new screens, an unusual device, or a flow the user cares about. If the feature has no screens, or only adds a field to an existing one, say so and suggest going straight to the build.

## Start

1. Read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/design-feature-ui.md`, if they exist: the devices, the UI stack, where prototypes go and how to open them. They take precedence over this skill's defaults. Look up what they don't cover, ask only for what you can't find, and offer to record the answer there.
2. Find the feature: the part of the branch name after its prefix, with a folder in `10_Docs/features/`. If there is no match, run `.agents/skills/define-feature/scripts/find-features.sh`, show what exists, and offer to switch. Never switch branches without the user's answer.
3. Read what is in the feature's folder. Without `functional-requirements.md`, suggest `define-feature` and stop. Without `system-design.md`, say the system design isn't finished and ask whether to go on. An existing `ui-design.md` means you are resuming: say where it stands.
4. Look at the app as it is: its pages, navigation, shared components and words. A new screen should look like it belongs, unless the user wants a change of direction.

## Settle the direction

Ask **one question at a time with the AskUserQuestion tool**, with 2 to 4 genuinely different options and your recommendation first. Use the option previews for small text sketches of layouts, which are easier to choose between than descriptions.

Ask what the requirements and the app don't already answer:

- **Where people are when they use it:** which device, at what distance, with how much attention. This shapes a screen more than anything else.
- **Where it lives:** a new page, part of an existing one, or a panel.
- **What matters most on each main screen:** what must be seen at a glance, and what can be a tap away.
- **How the main flow goes,** and how many steps it may take.

Stay off colors and spacing here: those are easier to judge in a prototype. When the layout is truly open, plan two or three alternatives that differ in structure, not in decoration.

Record each decision at once under `## Decisions` in `ui-design.md`, with the date and the reason, so a cleared conversation loses nothing.

## Prototype

Build the prototypes where the guidelines say, with the project's own UI stack and shared components, so the build can reuse the markup.

- **Made-up data only**, kept in one place. No server calls, services or database. Make it realistic enough to break a layout: long names, many items, none at all.
- **Clickable:** the main flow works from start to end in local state.
- **States you can switch to:** empty, loading, failed, not allowed, and a lot of data. Screens usually fall short here, and the requirements often say what must happen.
- **Accessible:** real buttons and labels, visible focus, enough contrast, and touch targets that suit the device.

Run the project's check command. Then take screenshots at each device's size and look at them yourself before showing the user. If you can't take screenshots, say that you haven't seen the result.

Show the user how to open the prototypes, what to try, the choices you are least sure of, and numbered open questions. Ask for feedback in plain text, and end your turn.

## Refine

For each round, change the prototype, look at it again, record decisions, and say what changed. Answer "why" questions before changing anything. When you disagree, say what it would cost the person using the screen.

Feedback on a screen often reveals more than a layout problem:

- **A requirement changes or is missing:** once the user agrees, edit `functional-requirements.md`, keeping the numbers.
- **A screen needs data or an action the system design doesn't provide:** change the design, following `design-feature-system`'s refine step, so the two never disagree. Tell the user when this happens.
- **It is a standing rule** ("we never use modals on the wall screen"): offer to add it to the guidelines.

## Finalize

When the feedback has run out, offer to finalize, and say what that does: complete `ui-design.md`, drop the alternatives that weren't chosen, commit and push. Wait for a clear yes.

1. Walk through the requirements. Each one that people can see or do has a screen that covers it.
2. Walk through the screens. Each thing a screen shows or does has an operation in the system design that provides it.
3. Complete `ui-design.md` from the template.
4. Follow the project's git rules, and commit the feature's folder and its prototypes to the feature branch. Push it.

Give the user the branch and the path. The next step is `build-feature`, which they start.

## Template for ui-design.md

```markdown
# {Feature name}: UI design

{The idea in two or three sentences. Prototypes: {where, and how to open them}.}

## Screens

### {Screen}

{Its purpose, who sees it, and on which device.}

- **Shows:** {most important first}
- **Actions:** {each with the operation that provides it}
- **States:** {empty, loading, failed, not allowed, a lot of data}
- **Requirements:** {FR-1, FR-4}

## Flows

{Each main flow as numbered steps across the screens.}

## Words

{Headings, labels, and messages whose wording was chosen on purpose.}

## Decisions

- {YYYY-MM-DD}: {What was decided, and why.}

## Open questions

- {What is unsettled, or "None".}
```

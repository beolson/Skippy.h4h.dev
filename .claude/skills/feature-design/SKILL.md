---
name: feature-design
description: Start a new Skippy feature, from its functional requirements to an approved design (*.design.json) reviewed in `just map`. Use when the user hands over requirements, describes a new feature, or asks for a design or proposed services, contracts or tables. Does not implement anything.
---

# Feature design: questions → technical design → refine → approval

You run phases 3–4 of [Feature-Dev-Process.md](../../../Feature-Dev-Process.md). Read it first, and
its **Design checklist** in full. The user owns the requirements and every sign-off; you do the
analysis and the design. **Write no implementation code in this skill.**

## 1. Set up

1. Name the feature: short kebab case, `<feature>`. Confirm it with the user if it isn't obvious.
2. Branch `feature/<feature>` from an up-to-date `main`. Design and build share this branch and ship
   as one PR.
3. The feature's folder is `10_Docs/designs/<feature>/`.

## 2. Requirements and UI

- Read `10_Docs/designs/<feature>/FunctionalRequirements.md`. If it doesn't exist, or the feature
  was only described in chat, run `/feature-requirements` first.
- If the feature has screens, read `UIDesign.md` and the prototypes at `/prototypes/<feature>`. Its
  "what each screen needs" is what the contracts must answer. If the feature has screens but no UI
  design yet, offer `/feature-ui-design` first.

## 3. Questions

Read [system-taxonomy.md](../../../10_Docs/system-taxonomy.md),
[persistence.md](../../../10_Docs/persistence.md#table-conventions) and the current map (`just map-json`
or the code), then ask the technical questions whose answers change the design:

- **At most 2 questions per round**, numbered, each with a recommended option (AskUserQuestion).
- Ask first about scope: what is in v1, and what waits.
- Then: where identity comes from, how scheduled work runs, what outside accounts or credentials
  are needed, anything the checklist leaves open.

**Record every answer** at once in a `## Decisions` section at the end of
`FunctionalRequirements.md`: one line each, with the date. Scope cuts go there too. Decisions never
live only in the chat: the build starts from a cleared session.

## 4. Draft the design

1. Write `10_Docs/designs/<feature>/<feature>.design.json`. The format is in
   [system-map.md](../../../10_Docs/system-map.md#designing-changes).
2. Start from the **fewest services that do the job**, and check the draft against every point of the
   Design checklist before showing it. Common misses: too many services, strategies at the manager
   layer, a Utility with one caller, tables without audit columns or foreign keys.
3. Run `just design 10_Docs/designs/<feature>/<feature>.design.json` until it reports no problems.

## 5. Report

End every design round in this shape:

- **Services:** a table of each service: kind, what it does, its operations.
- **Tables:** grouped by schema.
- **What you need to provide:** accounts, app registrations, keys, anything outside the repo. The
  user can start on these during the review.
- **To review:** `just map`, then pick the design under **Compare with**. The page reloads within 2
  seconds of each edit.
- **Open questions:** numbered, or "none".

## 6. Refine

For each round of feedback:

- When the user asks "what is X" or "why X", answer first. Change it only once they say so.
- When you disagree, say why. Don't comply silently.
- Edit the design, rerun `just design`, and add each decision to `## Decisions`.
- Say what changed and why, then end with the numbered **Open questions**.
- **If the map or the framework gets in the way**, fix it on this branch in its own commit. If the fix
  is big, offer a separate branch.

## 7. Approval

The design is approved only when the user says so in so many words. Then:

1. Commit `FunctionalRequirements.md` (with its decisions) and the design together, on
   `feature/<feature>`.
2. Tell the user the next step: clear the session (`/clear`), then run `/feature-build <feature>`.

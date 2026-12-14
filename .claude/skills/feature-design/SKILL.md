---
name: feature-design
description: Turn a feature's approved requirements (and UI design) into a technical design (the services, contracts, calls and data it adds or changes), refined with the user until approved. Use when the user asks for a technical or system design, proposed services, contracts or tables for a feature. Does not implement anything. Steps 3–4 of the feature process.
---

# Feature design: questions → technical design → refine → approval

Steps 3–4 of the feature process: requirements → UI design → technical design → build and review →
close-out. You propose and refine; the user approves. **Write no implementation code in this skill.**

## 0. Project settings

Read the project's feature-process doc: `10_Docs/feature-process.md`, or the one CLAUDE.md names.
From its **Project settings**, this skill uses the feature folder, the architecture docs, and the
technical design's format, check and review tool. Read its **Design checklist** in full, then the
architecture docs it points to (in `10_Docs/`): layers, who may call whom, naming, data conventions.

If the project has no design format of its own, write the design as `<feature folder>/Design.md`:
the components with their responsibilities and operations, the calls between them, the data model,
and the background jobs. Use diagrams where they help.

## 1. Read

1. `<feature folder>/FunctionalRequirements.md`, decisions included. If it doesn't exist, run
   `/feature-requirements` first.
2. `<feature folder>/UIDesign.md`, if there is one. Its "what each screen needs from the system" is
   what the design must provide. If the feature has screens but no UI design, offer
   `/feature-ui-design` first.
3. The system as it is now: the architecture docs, and the code or map of what exists.

## 2. Ask

Ask the technical questions whose answers change the design:

- **At most 2 questions per round**, numbered, each with a recommended option.
- Typical ones: where identity and permissions come from, how scheduled or background work runs,
  which outside services are involved and what credentials they need, what can wait.

**Record each answer** at once under `## Decisions` in `FunctionalRequirements.md`, one dated line
each. Decisions never live only in the chat.

## 3. Draft

1. Write the design in the project's format.
2. Start from the **fewest components that do the job**. Check the draft against every point of the
   project's design checklist and the architecture rules before showing it.
3. Run the project's design check until it reports no problems.

## 4. Report

End every design round in this shape:

- **Components:** a table of what each one is, what it does, and its operations.
- **Data:** what is stored, grouped as the project groups it.
- **Coverage:** each requirement (and each screen's needs) and what provides it.
- **What you need to provide:** accounts, app registrations, keys, anything outside the repo. The
  user can start on these during the review.
- **To review:** how to open the design in the project's review tool.
- **Open questions:** numbered, or "none".

## 5. Refine

For each round of feedback:

- When the user asks "what is X" or "why X", answer first, and change it only once they say so.
- When you disagree, say why instead of complying silently.
- Edit the design, rerun the check, and add each decision to `## Decisions`.
- Say what changed and why, then end with the numbered **Open questions**.
- **When a tool or framework gets in the way**, fix it on the feature branch in a commit of its own.
  If the fix is big, offer a separate branch.
- **When feedback states a standing rule** (one that should hold for every future design), offer to
  add it to the project's design checklist.

## 6. Approval

The design is approved only when the user says so in so many words. Then:

1. Commit the requirements (with their decisions) and the design together on the feature branch.
2. Next: `/feature-build <feature>`, after `/clear`.

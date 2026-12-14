---
name: feature-requirements
description: Help the user define what a new feature must do, in plain language, and write it as a numbered functional requirements document. Use when the user has an idea for a feature, wants to write or sharpen its requirements, or describes a feature that has no requirements yet. Non-technical, with no services, tables or code. Step 1 of the feature process.
---

# Feature requirements: idea → functional requirements

Step 1 of the feature process: requirements → UI design → technical design → build and review →
close-out. The user owns the requirements. You interview them, write down what they decide and
point out what's missing. **Stay non-technical:** the requirements say what the feature does for its
users, never how it is built. Leave services, tables, APIs and libraries to `/feature-design`.

## 0. Project settings

Read the project's feature-process doc: `10_Docs/feature-process.md`, or the one CLAUDE.md names.
Its **Project settings** give what this skill calls "the project's …": the feature folder, branch
rules, the users and their words, and the edge cases to always ask about. Skim the other docs in
`10_Docs/` and any as-is feature docs for how the product already behaves.

If the project has no such doc, ask the user for the feature folder and branch rules. Offer to
start the doc from [settings-template.md](settings-template.md), and write it when they agree.

## 1. Set up

1. Agree on a short kebab-case name, `<feature>`.
2. Create the feature branch as the project's branch rules say, unless you're already on it.
3. If `<feature folder>/FunctionalRequirements.md` exists, read it and work on that. Otherwise start
   from what the user has said.

## 2. Interview

Find what's missing in rounds:

- **At most 2 questions per round**, numbered, each with your recommended answer. Ask the most
  foundational questions first: those whose answers reshape the most.
- **Order:** who it's for and what problem it solves; what is in the first version and what waits;
  the main flows, step by step; who may do what; then the edge cases.
- **Edge cases:** the project's list, plus the usual ones: an outside service is down, two people
  change the same thing at once, there's nothing to show yet, someone has no access, something is
  deleted by mistake, a lot of data.
- Use the users' own words, from the project settings. Explain any term you introduce.
- When the user hasn't decided something and it can wait, add it under **Open questions** instead of
  pressing for an answer.

Write as you go, so nothing lives only in the chat.

## 3. Write the document

`<feature folder>/FunctionalRequirements.md`, in this shape:

```markdown
# <Feature>: functional requirements

<date>

## Overview and scope

<2–4 sentences: what it is and who it's for.>

**In scope for the first version**

- …

**Out of scope**

- …

## Concepts and roles

| Term | Definition |
| ---- | ---------- |

## <One section per flow or area>

<A short description, then numbered steps for a flow.>

**Requirements**

- **R1.** <One testable statement: what someone can do, or what the product does, and when.>

## Failures, removal and edge cases

**Requirements**

- **R…**

## Open questions and future work

**Open questions**

- [ ] …

**Future work**

- …

## Decisions

- <date>: <decision>
```

Rules for the requirements:

- **Number them** `R1`, `R2` … across the whole document, and never renumber. Later steps refer to
  them: the UI design maps screens to them, and the build hands over a checklist by number.
- Each one is **testable**: someone could try it and say yes or no. Replace words like "fast",
  "easy" or "secure" with what they mean ("changes appear within five minutes").
- One behaviour per requirement. Say who and when: "A manager can…", "When a sync fails, …".
- No solutions in disguise: "members choose which calendars to share", not "a selection table".
- **Decisions** collects what is decided along the way, in every later step too, one dated line
  each. It is how a decision survives a cleared session.

## 4. Review and hand over

1. Summarize the document for the user: scope, the flows, the number of requirements, and the open
   questions. Ask what is wrong or missing.
2. Revise until the user says the requirements are ready.
3. Commit the document on the feature branch.
4. Next: `/feature-ui-design <feature>` if the feature has screens, otherwise
   `/feature-design <feature>`. Suggest `/clear` first.

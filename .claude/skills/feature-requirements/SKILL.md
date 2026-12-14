---
name: feature-requirements
description: Help the user define what a new Skippy feature must do, in plain language, and write it to 10_Docs/designs/<feature>/FunctionalRequirements.md. Use when the user has an idea for a feature, wants to write or sharpen its requirements, or describes a feature that has no requirements yet. Non-technical: no services, tables or code.
---

# Feature requirements: idea → functional requirements

You run phase 1 of [Feature-Dev-Process.md](../../../Feature-Dev-Process.md). The user owns the
requirements: you interview them, write down what they decide, and point out gaps. **Stay
non-technical.** The requirements say what the feature does for the household, never how it is
built: no services, tables, APIs or libraries. Leave those to `/feature-design`.

## 1. Set up

1. Agree on a short kebab-case name, `<feature>`.
2. Branch `feature/<feature>` from an up-to-date `main`, unless you're already on it.
3. If `10_Docs/designs/<feature>/FunctionalRequirements.md` exists, read it and work on that.
   Otherwise start from what the user has said.

## 2. Interview

Find what's missing in rounds:

- **At most 2 questions per round**, numbered, each with your recommended answer. Ask the most
  foundational questions first: those whose answers reshape the most.
- **Order:** who it's for and what problem it solves; what is in v1 and what waits; the main flows,
  step by step; who may do what; then the edge cases.
- **Edge cases always worth asking about:** someone leaves the household; an outside service is
  down or revokes access; two people change the same thing; there's nothing to show yet; a child
  uses it; something is undone or deleted by mistake.
- Use the household's own words: member, manager, household, the wall screen, a phone. Explain any
  term you introduce.
- When the user hasn't decided something and it can wait, add it under **Open questions** instead of
  pressing for an answer.

Write as you go, so nothing lives only in the chat.

## 3. Write the document

`10_Docs/designs/<feature>/FunctionalRequirements.md`, in this shape:

```markdown
# <Feature>: functional requirements

<date>

## Overview and scope

<2–4 sentences: what it is and who it's for.>

**In scope for v1**

- …

**Out of scope for v1**

- …

## Concepts and roles

| Term | Definition |
| ---- | ---------- |

## <One section per flow or area>

<A short description, then numbered steps for a flow.>

**Requirements**

- **R1.** <One testable statement: what someone can do, or what the app does, and when.>

## Failures, removal and edge cases

**Requirements**

- **R…**

## Open questions and future work

**Open questions**

- [ ] …

**Future work**

- …
```

Rules for the requirements themselves:

- **Number them** `R1`, `R2` … across the whole document, and never renumber. The build hands over a
  checklist against these numbers, and later changes refer to them.
- Each one is **testable**: someone could try it in the app and say yes or no. Replace words like
  "fast", "easy" or "secure" with what they mean ("synced events appear within the sync interval").
- One behaviour per requirement. Say who and when: "A manager can…", "When a sync fails, …".
- No solutions in disguise: "members choose which calendars to share", not "a calendar_selection
  table".

## 4. Review and hand over

1. Read the document back to the user as a short summary: scope, the flows, the count of
   requirements and the open questions. Ask what is wrong or missing.
2. Revise until the user says the requirements are ready.
3. Commit the document on `feature/<feature>`.
4. Next step: `/feature-ui-design <feature>` if the feature has screens, otherwise
   `/feature-design <feature>`.

---
name: define-feature
description: Interview the user, one question at a time, to define a feature's scope and functional requirements, then write them to a functional-requirements.md file. Use this whenever the user wants to define, scope, spec out or write requirements for a feature, describes a new feature idea that isn't pinned down yet, or asks to revise a feature's existing requirements, even if they don't say "requirements". Not for technical design or implementation.
---

# Define a feature

Interview the user until you both understand what the feature must do, then write it down. The result is the input to a later design step, done by someone who wasn't in this conversation, so anything left unsaid here will be guessed at there.

## Stay on what, not how

Requirements describe what people can do and what they can observe. How it gets built is decided later, and deciding it here closes off options before anyone has weighed them.

The test: **would this statement still be true if the feature were rebuilt with completely different technology?** If not, it is a solution.

| Solution                                    | Requirement                                                        |
| ------------------------------------------- | ------------------------------------------------------------------ |
| Run a nightly job that purges old records   | A deleted item can be restored for 30 days, then is gone for good  |
| Cache the results so the page loads quickly | Search results appear within a second                              |
| Add a `role` column to the users table      | Only an organizer can remove someone from the group                |

This applies to your questions and their options too: don't ask about storage, services, APIs, libraries or architecture.

When the user offers a solution, ask what need is behind it and record the need. Some technical-sounding statements are real requirements, because they are fixed from outside ("it must work with people's existing Google calendars"). Record those as constraints. If it's unclear which one you're hearing, ask.

## Before the first question

1. Read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/define-feature.md`, if they exist: who uses the product, and what this project always asks about. They take precedence over this skill's defaults.
2. If the user hasn't said what the feature is, ask them to describe it in their own words.
3. Look up what you can: the project's docs, any existing requirements for this feature, and how the product behaves today. Never ask the user for a fact you could find. Use what you learn to ask sharper questions about behavior, not to start designing.
4. Agree on a short kebab-case feature name, such as `guest-invitations`. Suggest one when the feature is clear enough to name.

If the request is really several independent features, say so and ask which one to define first.

## The interview

Ask **one question at a time with the AskUserQuestion tool**: one call, one question, then wait. Each answer changes what is worth asking next, and a single question gets a more considered answer than a batch.

**Follow one line of thought at a time.** Jumping between topics makes the user reload context for every question, and leaves areas half settled.

1. Settle the purpose, people and scope first, so you don't work out the details of something that gets cut.
2. Scope gives you the feature's areas of behavior, such as inviting a guest or removing one. Take them one at a time, starting with the one the others depend on most.
3. Within an area, ask the question that most affects the rest of that area, then let each answer lead to the next: the normal path, then its rules, then what can go wrong.
4. When the area is settled, sum it up in a sentence or two and say which area is next. Put that in the next question's text, so the user sees the change of topic.

If an answer raises something in another area, note it and bring it up when you get there. Switch early only when it could change the scope or undo what you are settling now; say why, then come back.

For each question:

- Make the question stand on its own. The user may see only the question, not the text before it.
- Offer 2 to 4 concrete, genuinely different options. Put the one you recommend first, marked "(Recommended)", and use its description to say why. The tool adds a free-text choice itself.
- Use multi-select when several options can be true at once, such as what is in the first version.

Across the interview, cover these, skipping what is already answered or doesn't apply:

- **Purpose:** the problem, who has it, and what is better once this exists.
- **People:** who uses it, and who may do what.
- **Scope:** what is in this version, what waits, and what is deliberately excluded.
- **Behavior:** what each person can do, step by step, and what they see as a result.
- **Rules:** limits, defaults, conditions, and what happens when two rules conflict.
- **The unhappy paths:** nothing there yet, invalid input, failure, two people acting at once, changing your mind, removal.
- **Effect on what exists:** which current behavior changes, and what happens to data people already have.

This is a check for gaps, not a script. Behavior, rules and unhappy paths come up within each area, not as separate passes over the whole feature. When an answer is vague ("fast", "easy", "the usual"), ask what it means in a concrete case. When it contradicts an earlier answer, point out the conflict and ask which holds. When scope grows, ask whether the addition belongs in this version. Disagree when you have a reason to.

The interview is done when you could describe any reasonable situation in the feature and the user wouldn't be surprised by what you say happens. Match its length to the feature: a small one may take five questions. If the user wants to stop early, stop, and list what is unsettled as open questions.

## Confirm, then write

1. Show the complete draft in the conversation, using the template below. Check each line against the test above first. Point out anything you assumed rather than heard.
2. Ask in plain text whether it is ready to be written, and end your turn. Don't use AskUserQuestion here: its dialog can cover the draft the user needs to read.
3. If they want changes, make them and show what changed. If a change opens a new question, go back to the interview.
4. Once they confirm, write it to `10_Docs/features/{feature-name}/functional-requirements.md`, relative to the project root, creating the folder if needed. Don't write the file before they confirm. If it already exists, read it first and revise it, keeping what still holds.

Then give the user the path, and offer to commit it to the feature's own branch. The later steps find the feature by its branch name, so it must end with the feature name: `feature/guest-invitations`. If they agree, create the branch from an up-to-date main branch, following the project's git rules, and commit only the requirements. Uncommitted changes that aren't this feature's stay out of it: if they get in the way, ask.

Stop there. The next step is `design-feature-system`, which the user starts.

## Template

Leave out a section that would be empty, except **Out of scope** and **Open questions**, where "None" tells the reader it was considered.

```markdown
# {Feature name}

## Overview

{The problem, who has it, and what this feature makes possible. One short paragraph.}

## People

{Each role, and what it may do.}

## Scope

**In scope**

- {…}

**Out of scope**

- {What is excluded or waits, with the reason when it isn't obvious.}

## Terms

{Words that have a specific meaning in this feature, each defined once and used consistently.}

## Functional requirements

### {Area of behavior}

- **FR-1:** {One observable behavior or rule, specific enough to check whether it is met.}
- **FR-2:** {…}

## Constraints

{What is fixed from outside and not open to design.}

## Open questions

- {What is unsettled, and what depends on it.}
```

Number requirements in one sequence across all areas, so later work can refer to them. When revising, keep existing numbers and give new requirements new ones. State unhappy paths as requirements, in the area they belong to.

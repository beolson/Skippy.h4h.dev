---
name: verify-feature
description: Check that a built feature is what was wanted - test every functional requirement against the running app with evidence, compare the code with the system and UI designs, guide the user through trying it, fix what turns up, and get their sign-off. Use after build-feature, or whenever the user asks whether a feature is finished, complete, working or matches its requirements, asks what is missing, reports problems while trying a new feature, or is ready to sign it off. Not for reviewing code style.
---

# Verify a feature

Find out whether what was built is what was wanted. These are two questions: whether it meets the requirements, which you can check, and whether the requirements were right, which only the user can tell by using it.

Passing tests aren't the answer to either. They show that the code does what its author had in mind.

## Start

1. Read `10_Docs/Feature_Guidelines/project.md` and `10_Docs/Feature_Guidelines/verify-feature.md`, if they exist: how to run the app, sign in, read logs and run the checks. They take precedence over this skill's defaults. Look up what they don't cover, ask only for what you can't find, and offer to record the answer there.
2. Find the feature: the part of the branch name after its prefix, with a folder in `10_Docs/features/`. If there is no match, run `.agents/skills/define-feature/scripts/find-features.sh`, show what exists, and offer to switch. Never switch branches without the user's answer.
3. Read the requirements first, and work out how you would test each one **before** reading the code. Then read the designs and their decisions.
4. If `verification.md` exists, you are resuming: continue from what it leaves open.

## Check it yourself

**1. The project's checks,** end-to-end tests included, and the design check. If something basic fails, fix it before going further.

**2. Every requirement, one by one.** Use the running app the way a person would, unhappy paths included. Where that isn't possible, such as "after 24 hours", use a test that controls the clock or the data. Reading the code is the weakest evidence, so say so when it is all you have.

Give each requirement a result:

| Result        | Means                                                                    |
| ------------- | ------------------------------------------------------------------------ |
| **Met**       | You saw it work. Say how                                                 |
| **Not met**   | It doesn't do this, or does it wrongly                                   |
| **Different** | It does something else that may be fine. The user decides                |
| **Deferred**  | The user agreed to leave it out. Point to the decision                   |
| **Unchecked** | You couldn't test it. Say why, and how the user could                    |

Don't record "met" for something you only expect to work. An honest "unchecked" tells the user where to look.

**3. The designs.** Does each screen have the layout, words and states in `ui-design.md`? Does the code follow the decisions in `system-design.md`, including those the design check can't see?

**4. What was there before.** Try the existing features this one touches.

Write the results to `verification.md` as you go, so nothing is lost if the session ends.

## Fix what you found

Fix what is clearly wrong. Find the cause first, then add a test for that case. A fix that changes the structure or the behavior follows `build-feature`'s "When the design doesn't hold". Test the requirement again afterwards, and whatever else the fix could affect. Leave each "different" for the user.

## Let the user try it

Give them a summary, not the whole table: how many requirements are met, and each one that isn't or that needs their decision. Then say how to start the app, and give a short walk through the main flows, with what they should see. Put what you couldn't check first.

Ask what they think in plain text, and end your turn. For each thing they report:

1. Find the cause before changing anything, from the logs and the data. If it was hard to see, improve the error or the log line as part of the fix.
2. Decide what kind of thing it is. A **defect** gets a fix and a test. A **change of mind** changes the requirement first, then the code. A **new idea** may belong in a later feature: say so, and let the user choose.
3. Say how to see the fix: a restart, a step to repeat.
4. Update `verification.md`.

## Sign-off

When nothing is open, ask whether the feature is done. Only the user's clear yes counts, not silence or "nice". Then run the project's checks a last time, record the sign-off with its date, commit, and push.

The next step is `retro-feature`, which the user starts.

## Template for verification.md

```markdown
# {Feature name}: verification

{Signed off on YYYY-MM-DD, or "Not signed off".} Checks run at commit {sha}: {each command, and whether it passed}.

## Requirements

| Requirement | Result | Evidence |
| ----------- | ------ | -------- |

## Found and fixed

- {What was wrong, its cause, and the test that now covers it.}

## Open

- {What still needs a fix or a decision, or "None".}
```
